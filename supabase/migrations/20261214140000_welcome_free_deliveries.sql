-- Welcome offer: a customer's first N orders (3 by default) get free delivery.
-- The admin switches the offer on and off; it starts OFF.
--
-- How the money works:
--   * The customer pays the purchase only. The whole delivery fee is discounted, through the same
--     orders.loyalty_discount_minor column the points discount uses, so receipts, the driver's amount to
--     collect, settlements and the reconciliation report all pick it up without further changes.
--   * The driver is not out of pocket: at settlement the fee the driver did not collect is credited to the
--     driver's wallet (entry type welcome_delivery_credit), next to the usual commission entry. Net effect
--     for the driver is fee minus commission, the same as on a normal order.
--   * Reversing a settlement takes the credit back; settling again credits it again.
--
-- Which orders count: every order of the customer that is not cancelled. A cancelled welcome order
-- gives its free delivery back. Orders that redeem points are never welcome orders.
--
-- Safe to run more than once.

alter table public.app_offers
  add column if not exists welcome_enabled boolean not null default false,
  add column if not exists welcome_free_orders smallint not null default 3;
alter table public.app_offers drop constraint if exists app_offers_welcome_free_orders_check;
alter table public.app_offers add constraint app_offers_welcome_free_orders_check check (welcome_free_orders between 1 and 10);

alter table public.orders
  add column if not exists welcome_free_delivery boolean not null default false;
-- public.orders only exposes explicitly granted columns to clients.
grant select (welcome_free_delivery) on public.orders to authenticated;

-- Decide on insert whether the order is a welcome order, then compute the discount.
-- private.create_customer_order locks the customer's loyalty account before inserting, so two orders
-- sent at the same moment by one customer are counted one after the other.
create or replace function private.apply_loyalty_delivery_discount()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_enabled boolean;
  v_free_orders integer;
begin
  if tg_op = 'INSERT' then
    -- Never taken from the caller.
    new.welcome_free_delivery := false;
    if new.customer_id is not null and new.loyalty_discount_tier_points = 0 then
      select welcome_enabled, welcome_free_orders into v_enabled, v_free_orders from public.app_offers where id = 1;
      if coalesce(v_enabled, false) and (
        select count(*) from public.orders o where o.customer_id = new.customer_id and o.status <> 'cancelled'
      ) < v_free_orders then
        new.welcome_free_delivery := true;
      end if;
    end if;
  end if;
  if new.welcome_free_delivery then
    new.loyalty_discount_minor := new.delivery_fee_minor;
  else
    new.loyalty_discount_minor := least(new.delivery_fee_minor,
      private.loyalty_discount_for(new.delivery_fee_minor,new.loyalty_discount_tier_points));
  end if;
  return new;
end;
$$;
revoke all on function private.apply_loyalty_delivery_discount() from public, anon, authenticated;

-- Wallet ledger: a new entry type for the fee LABBAYK pays the driver on a welcome order.
alter table public.driver_wallet_ledger
  drop constraint if exists driver_wallet_ledger_entry_type_check,
  drop constraint if exists driver_wallet_ledger_entry_shape_check;
alter table public.driver_wallet_ledger
  add constraint driver_wallet_ledger_entry_type_check
    check (entry_type in ('cash_top_up','delivery_commission','wallet_reversal','manual_adjustment','welcome_delivery_credit')),
  add constraint driver_wallet_ledger_entry_shape_check check (
    (entry_type='cash_top_up' and amount_minor>0 and order_id is null and reversal_of_entry_id is null and settlement_id is null)
    or (entry_type='delivery_commission' and amount_minor<0 and order_id is not null and reversal_of_entry_id is null and settlement_id is not null)
    or (entry_type='wallet_reversal' and reversal_of_entry_id is not null and settlement_id is null)
    or (entry_type='manual_adjustment' and order_id is null and reversal_of_entry_id is null and settlement_id is null)
    or (entry_type='welcome_delivery_credit' and amount_minor>0 and order_id is not null and reversal_of_entry_id is null and settlement_id is not null)
  );
create unique index if not exists driver_wallet_one_welcome_credit_per_settlement
  on public.driver_wallet_ledger(settlement_id) where entry_type='welcome_delivery_credit';

-- Settlement: same as before, plus the welcome credit.
create or replace function private.settle_order_cash(p_order_id uuid, p_idempotency_key uuid, p_actor uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_balance bigint;
  v_commission bigint;
  v_collected bigint;
  v_welcome_credit bigint;
  v_settlement_id bigint;
  v_existing public.cash_settlements%rowtype;
begin
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  select * into v_existing from public.cash_settlements where idempotency_key=p_idempotency_key;
  if found then
    if v_existing.order_id<>p_order_id then raise exception 'Idempotency key was used for another order'; end if;
    return (select coalesce(sum(amount_minor),0) from public.driver_wallet_ledger where driver_id=v_existing.driver_id);
  end if;
  if v_order.status='settled' then
    if not exists(select 1 from public.cash_settlements s where s.order_id=p_order_id
      and not exists(select 1 from public.cash_settlement_reversals r where r.settlement_id=s.id))
    then raise exception 'Settled order is missing its active cash reconciliation'; end if;
    return (select coalesce(sum(amount_minor),0) from public.driver_wallet_ledger where driver_id=v_order.driver_id);
  end if;
  if v_order.status<>'delivered' or v_order.purchase_amount_minor is null or v_order.driver_id is null then
    raise exception 'Only a delivered order with recorded purchase cost can be settled';
  end if;
  if v_order.commission_rate_basis_points is null then raise exception 'Commission policy was not snapshotted for this order'; end if;
  if exists(select 1 from public.cash_settlements s where s.order_id=p_order_id
    and not exists(select 1 from public.cash_settlement_reversals r where r.settlement_id=s.id))
  then raise exception 'Order already has an active settlement'; end if;
  perform 1 from public.driver_profiles where user_id=v_order.driver_id for update;
  if not found then raise exception 'Driver wallet not found'; end if;
  select coalesce(sum(amount_minor),0) into v_balance from public.driver_wallet_ledger where driver_id=v_order.driver_id;
  v_commission:=floor(v_order.delivery_fee_minor*v_order.commission_rate_basis_points/10000.0+0.5)::bigint;
  v_collected:=coalesce(v_order.cash_collected_minor,
    v_order.purchase_amount_minor+v_order.delivery_fee_minor-v_order.loyalty_discount_minor);
  insert into public.cash_settlements(order_id,driver_id,idempotency_key,purchase_amount_minor,delivery_fee_minor,
      commission_rate_basis_points,commission_amount_minor,driver_earning_minor,cash_collected_minor,settled_by)
    values(p_order_id,v_order.driver_id,p_idempotency_key,v_order.purchase_amount_minor,v_order.delivery_fee_minor,
      v_order.commission_rate_basis_points,v_commission,v_order.delivery_fee_minor-v_commission,v_collected,p_actor)
    returning id into v_settlement_id;
  if v_commission>0 then
    insert into public.driver_wallet_ledger(driver_id,amount_minor,entry_type,idempotency_key,order_id,settlement_id,reason,actor_id)
      values(v_order.driver_id,-v_commission,'delivery_commission',p_idempotency_key,p_order_id,v_settlement_id,
        'عمولة توصيل مستحقة عن الطلب '||left(p_order_id::text,8),p_actor);
  end if;
  -- A welcome-offer order: the customer paid no delivery fee, so the fee the driver did not collect is
  -- credited to the driver's wallet. The driver ends up with the same earning as on a normal order.
  v_welcome_credit:=case when v_order.welcome_free_delivery
    then least(v_order.delivery_fee_minor,v_order.loyalty_discount_minor) else 0 end;
  if v_welcome_credit>0 then
    insert into public.driver_wallet_ledger(driver_id,amount_minor,entry_type,idempotency_key,order_id,settlement_id,reason,actor_id)
      values(v_order.driver_id,v_welcome_credit,'welcome_delivery_credit',md5(p_idempotency_key::text||':welcome')::uuid,
        p_order_id,v_settlement_id,'أجرة توصيل على حساب لَبّيك (عرض الترحيب) للطلب '||left(p_order_id::text,8),p_actor);
  end if;
  update public.orders set status='settled' where id=p_order_id;
  insert into public.order_events(order_id,actor_id,event_type,details)
    values(p_order_id,p_actor,'cash_settled',jsonb_build_object('settlement_id',v_settlement_id,
      'purchase_amount_minor',v_order.purchase_amount_minor,'delivery_fee_minor',v_order.delivery_fee_minor,
      'loyalty_discount_minor',v_order.loyalty_discount_minor,'cash_collected_minor',v_collected,
      'commission_minor',v_commission,'commission_collection','driver_pays_admin_after_delivery',
      'welcome_credit_minor',v_welcome_credit,
      'commission_due_after_settlement',greatest(0,-(v_balance-v_commission+v_welcome_credit)),
      'driver_earning_minor',v_order.delivery_fee_minor-v_commission));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
    values(p_actor,'settle_cash_order','order',p_order_id::text,'تسوية تلقائية عند تسليم الطلب',
      jsonb_build_object('status','delivered'),jsonb_build_object('status','settled','settlement_id',v_settlement_id,
        'customer_cash_collected_minor',v_collected,'loyalty_discount_minor',v_order.loyalty_discount_minor,
        'commission_minor',v_commission,'driver_earning_minor',v_order.delivery_fee_minor-v_commission,
        'welcome_credit_minor',v_welcome_credit,'idempotency_key',p_idempotency_key));
  return v_balance-v_commission+v_welcome_credit;
end;
$$;revoke all on function private.settle_order_cash(uuid,uuid,uuid) from public,anon,authenticated;

-- Settlement reversal: same as before, and takes the welcome credit back.
create or replace function private.reverse_cash_settlement(p_settlement_id bigint, p_reason text, p_idempotency_key uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid:=auth.uid();
  v_settlement public.cash_settlements%rowtype;
  v_order public.orders%rowtype;
  v_existing public.cash_settlement_reversals%rowtype;
  v_commission_entry_id bigint;
  v_welcome_entry_id bigint;
  v_welcome_credit bigint := 0;
  v_balance bigint;
begin
  if not private.is_admin() then raise exception 'Administrator access required' using errcode='42501'; end if;
  if p_settlement_id is null then raise exception 'Cash settlement is required'; end if;
  if p_reason is null or char_length(trim(p_reason)) not between 5 and 500 then raise exception 'A reason is required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;
  select * into v_settlement from public.cash_settlements where id=p_settlement_id;
  if not found then raise exception 'Cash settlement not found'; end if;
  select * into v_order from public.orders where id=v_settlement.order_id for update;
  if not found then raise exception 'Settlement order not found'; end if;
  select * into v_settlement from public.cash_settlements where id=p_settlement_id for update;
  select * into v_existing from public.cash_settlement_reversals where settlement_id=p_settlement_id;
  if found then
    if v_existing.idempotency_key<>p_idempotency_key or v_existing.reason<>trim(p_reason) then
      raise exception 'Cash settlement has already been reversed';
    end if;
    return (select coalesce(sum(amount_minor),0) from public.driver_wallet_ledger where driver_id=v_settlement.driver_id);
  end if;
  if v_order.status<>'settled' then raise exception 'Only the active settlement of a settled order can be reversed'; end if;
  if exists(select 1 from public.cash_settlements newer where newer.order_id=v_settlement.order_id
    and newer.id>v_settlement.id and not exists(
      select 1 from public.cash_settlement_reversals r where r.settlement_id=newer.id))
  then raise exception 'Only the latest active settlement can be reversed'; end if;
  perform 1 from public.driver_profiles where user_id=v_settlement.driver_id for update;
  if not found then raise exception 'Driver wallet not found'; end if;
  insert into public.cash_settlement_reversals(settlement_id,idempotency_key,reason,reversed_by)
    values(p_settlement_id,p_idempotency_key,trim(p_reason),v_actor);
  if v_settlement.commission_amount_minor>0 then
    select id into v_commission_entry_id from public.driver_wallet_ledger
      where settlement_id=p_settlement_id and entry_type='delivery_commission' for update;
    if not found then raise exception 'Settlement commission ledger entry is missing'; end if;
    v_balance:=private.reverse_driver_wallet_entry(v_commission_entry_id,trim(p_reason),p_idempotency_key);
  else
    select coalesce(sum(amount_minor),0) into v_balance from public.driver_wallet_ledger where driver_id=v_settlement.driver_id;
  end if;
  -- Take back the welcome-offer credit of this settlement too; settling again credits it again.
  select id,amount_minor into v_welcome_entry_id,v_welcome_credit from public.driver_wallet_ledger
    where settlement_id=p_settlement_id and entry_type='welcome_delivery_credit' for update;
  if found then
    v_balance:=private.reverse_driver_wallet_entry(v_welcome_entry_id,trim(p_reason),md5(p_idempotency_key::text||':welcome')::uuid);
  else
    v_welcome_credit:=0;
  end if;
  update public.orders set status='delivered' where id=v_settlement.order_id;
  insert into public.order_events(order_id,actor_id,event_type,details)
    values(v_settlement.order_id,v_actor,'cash_settlement_reversed',jsonb_build_object('settlement_id',p_settlement_id,
      'commission_returned_minor',v_settlement.commission_amount_minor,
      'welcome_credit_taken_back_minor',v_welcome_credit));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
    values(v_actor,'reverse_cash_settlement','cash_settlement',p_settlement_id::text,trim(p_reason),
      jsonb_build_object('order_status','settled','commission_minor',v_settlement.commission_amount_minor,
        'cash_collected_minor',v_settlement.cash_collected_minor),
      jsonb_build_object('order_status','delivered','commission_returned_minor',v_settlement.commission_amount_minor,
        'wallet_reversal_entry_id',v_commission_entry_id,'welcome_credit_taken_back_minor',v_welcome_credit));
  return v_balance;
end;
$$;revoke all on function private.reverse_cash_settlement(bigint,text,uuid) from public,anon;
grant execute on function private.reverse_cash_settlement(bigint,text,uuid) to authenticated;

-- A welcome credit is only reversed together with its settlement, like a commission.
create or replace function private.reverse_driver_wallet_entry(p_entry_id bigint, p_reason text, p_idempotency_key uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_driver_id uuid;
  v_original public.driver_wallet_ledger%rowtype;
  v_existing public.driver_wallet_ledger%rowtype;
  v_balance bigint;
  v_reversal_id bigint;
begin
  if not private.is_admin() then raise exception 'Administrator access required' using errcode = '42501'; end if;
  if p_entry_id is null then raise exception 'Wallet entry is required'; end if;
  if p_reason is null or char_length(trim(p_reason)) not between 5 and 500 then raise exception 'A reason is required'; end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required'; end if;

  select driver_id into v_driver_id from public.driver_wallet_ledger where id=p_entry_id;
  if not found then raise exception 'Wallet entry not found'; end if;
  perform 1 from public.driver_profiles where user_id=v_driver_id for update;
  if not found then raise exception 'Driver wallet not found'; end if;
  select * into v_original from public.driver_wallet_ledger where id=p_entry_id for update;
  if not found or v_original.driver_id<>v_driver_id then raise exception 'Wallet entry changed'; end if;
  if v_original.entry_type='wallet_reversal' then raise exception 'A reversal cannot itself be reversed'; end if;
  if v_original.entry_type='delivery_commission' and not exists (
    select 1 from public.cash_settlement_reversals r where r.settlement_id=v_original.settlement_id
  ) then raise exception 'Reverse the cash settlement to return its commission'; end if;
  if v_original.entry_type='welcome_delivery_credit' and not exists (
    select 1 from public.cash_settlement_reversals r where r.settlement_id=v_original.settlement_id
  ) then raise exception 'Reverse the cash settlement to take back its welcome credit'; end if;

  select * into v_existing from public.driver_wallet_ledger
    where driver_id=v_driver_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.entry_type<>'wallet_reversal' or v_existing.reversal_of_entry_id<>p_entry_id
      or v_existing.amount_minor<>-v_original.amount_minor or v_existing.reason<>trim(p_reason)
    then raise exception 'Idempotency key was already used for different wallet details'; end if;
    return (select coalesce(sum(amount_minor),0) from public.driver_wallet_ledger where driver_id=v_driver_id);
  end if;
  if exists (select 1 from public.driver_wallet_ledger where reversal_of_entry_id=p_entry_id) then
    raise exception 'Wallet entry has already been reversed';
  end if;
  select coalesce(sum(amount_minor),0) into v_balance from public.driver_wallet_ledger where driver_id=v_driver_id;
  -- Reversals that belong to a reversed settlement may leave an amount due, so negative balances are valid there.
  if v_balance-v_original.amount_minor<0 and v_original.entry_type not in ('delivery_commission','welcome_delivery_credit') then
    raise exception 'Reversal would make the driver wallet negative';
  end if;

  insert into public.driver_wallet_ledger(
    driver_id,amount_minor,entry_type,idempotency_key,order_id,reversal_of_entry_id,reason,actor_id
  ) values (
    v_driver_id,-v_original.amount_minor,'wallet_reversal',p_idempotency_key,v_original.order_id,p_entry_id,trim(p_reason),v_actor
  ) returning id into v_reversal_id;
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
  values(v_actor,'reverse_driver_wallet_entry','driver_wallet',v_driver_id::text,trim(p_reason),
    jsonb_build_object('entry_id',p_entry_id,'amount_minor',v_original.amount_minor,'entry_type',v_original.entry_type),
    jsonb_build_object('reversal_entry_id',v_reversal_id,'reversal_of_entry_id',p_entry_id,
      'amount_minor',-v_original.amount_minor,'order_id',v_original.order_id,'settlement_id',v_original.settlement_id));
  return v_balance-v_original.amount_minor;
end;
$$;
-- Admin switch.
create or replace function private.set_welcome_offer(p_enabled boolean,p_free_orders integer,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_before public.app_offers%rowtype;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_enabled is null then raise exception 'Enabled flag is required'; end if;
  if p_free_orders is null or p_free_orders not between 1 and 10 then raise exception 'Free orders must be 1 to 10'; end if;
  if p_reason is null or char_length(trim(p_reason)) not between 5 and 500 then raise exception 'A reason is required'; end if;
  select * into v_before from public.app_offers where id = 1 for update;
  if not found then raise exception 'Offers row is missing'; end if;
  update public.app_offers set welcome_enabled = p_enabled, welcome_free_orders = p_free_orders,
    updated_by = v_actor, updated_at = now() where id = 1;
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
    values(v_actor,'set_welcome_offer','app_offer','1',trim(p_reason),
      jsonb_build_object('welcome_enabled',v_before.welcome_enabled,'welcome_free_orders',v_before.welcome_free_orders),
      jsonb_build_object('welcome_enabled',p_enabled,'welcome_free_orders',p_free_orders));
end;
$$;
revoke all on function private.set_welcome_offer(boolean,integer,text) from public, anon;
grant execute on function private.set_welcome_offer(boolean,integer,text) to authenticated;

create or replace function public.set_welcome_offer(p_enabled boolean,p_free_orders integer,p_reason text)
returns void language sql security invoker set search_path = '' as $$
  select private.set_welcome_offer($1,$2,$3);
$$;
revoke all on function public.set_welcome_offer(boolean,integer,text) from public, anon;
grant execute on function public.set_welcome_offer(boolean,integer,text) to authenticated;

-- What the signed-in customer has left, and which of their orders are welcome orders.
create or replace function private.get_welcome_offer()
returns table(enabled boolean, free_orders integer, remaining integer, order_ids uuid[])
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_enabled boolean;
  v_free integer;
  v_used integer;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select o.welcome_enabled, o.welcome_free_orders into v_enabled, v_free from public.app_offers o where o.id = 1;
  v_enabled := coalesce(v_enabled, false);
  v_free := coalesce(v_free, 3);
  select count(*) into v_used from public.orders o where o.customer_id = v_user and o.status <> 'cancelled';
  return query select v_enabled, v_free,
    case when v_enabled then greatest(0, v_free - v_used) else 0 end,
    coalesce((select array_agg(o.id) from public.orders o
      where o.customer_id = v_user and o.welcome_free_delivery and o.status <> 'cancelled'), '{}'::uuid[]);
end;
$$;
revoke all on function private.get_welcome_offer() from public, anon;
grant execute on function private.get_welcome_offer() to authenticated;

create or replace function public.get_welcome_offer()
returns table(enabled boolean, free_orders integer, remaining integer, order_ids uuid[])
language sql stable security invoker set search_path = '' as $$
  select * from private.get_welcome_offer();
$$;
revoke all on function public.get_welcome_offer() from public, anon;
grant execute on function public.get_welcome_offer() to authenticated;

notify pgrst, 'reload schema';
