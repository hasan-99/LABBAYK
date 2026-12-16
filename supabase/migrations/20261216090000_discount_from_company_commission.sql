-- Who pays for a delivery discount (points discount or welcome free delivery):
--   1. First the company: the discount comes off the company's commission.
--   2. Only if the discount is bigger than the commission, the rest comes off the driver's share.
--      The administration settles that with the driver by hand (manual adjustment) if it wants to.
--
-- Example, fee 10,000 at 60%: commission 6,000, driver share 4,000.
--   * No discount:              driver collects 10,000 of fee, owes 6,000, keeps 4,000.
--   * Points 40% (4,000 off):   driver collects  6,000 of fee, owes 2,000, keeps 4,000.
--   * Welcome free (10,000 off): driver collects 0, owes 0, keeps 0 (4,000 off the driver's share).
--
-- What changes compared with 20261214140000_welcome_free_deliveries.sql:
--   * commission_amount_minor = max(0, round(fee x rate) - discount)   (was round(fee x rate)).
--   * No automatic welcome_delivery_credit any more. Old credits stay as they are, and reversing an
--     old settlement still takes its credit back.
--   * driver_earning_minor = fee - discount - commission (what the driver keeps of the fee).
-- Only settlements made after this runs use the new rule; settled orders are not touched.
--
-- Safe to run more than once.

-- driver_earning_minor used to be fee - commission. New rows keep fee - discount - commission;
-- earlier rows are not re-checked (NOT VALID), so their history stays exactly as it was.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
    where conrelid = 'public.cash_settlements'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%driver_earning_minor = (delivery_fee_minor - commission_amount_minor)%'
  loop execute format('alter table public.cash_settlements drop constraint %I', c); end loop;
end $$;
alter table public.cash_settlements drop constraint if exists cash_settlements_driver_earning_after_discount;
alter table public.cash_settlements add constraint cash_settlements_driver_earning_after_discount
  check (driver_earning_minor = delivery_fee_minor - least(delivery_fee_minor, loyalty_discount_minor) - commission_amount_minor
         or created_at < '2026-12-16 00:00:00+00') not valid;

create or replace function private.settle_order_cash(p_order_id uuid, p_idempotency_key uuid, p_actor uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_balance bigint;
  v_full_commission bigint;
  v_discount bigint;
  v_commission bigint;
  v_earning bigint;
  v_collected bigint;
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
  -- The discount comes off the company's commission first, then off the driver's share.
  v_full_commission:=floor(v_order.delivery_fee_minor*v_order.commission_rate_basis_points/10000.0+0.5)::bigint;
  v_discount:=least(v_order.delivery_fee_minor,greatest(0,v_order.loyalty_discount_minor));
  v_commission:=greatest(0,v_full_commission-v_discount);
  v_earning:=v_order.delivery_fee_minor-v_discount-v_commission;
  v_collected:=coalesce(v_order.cash_collected_minor,
    v_order.purchase_amount_minor+v_order.delivery_fee_minor-v_order.loyalty_discount_minor);
  insert into public.cash_settlements(order_id,driver_id,idempotency_key,purchase_amount_minor,delivery_fee_minor,
      commission_rate_basis_points,commission_amount_minor,driver_earning_minor,cash_collected_minor,settled_by)
    values(p_order_id,v_order.driver_id,p_idempotency_key,v_order.purchase_amount_minor,v_order.delivery_fee_minor,
      v_order.commission_rate_basis_points,v_commission,v_earning,v_collected,p_actor)
    returning id into v_settlement_id;
  if v_commission>0 then
    insert into public.driver_wallet_ledger(driver_id,amount_minor,entry_type,idempotency_key,order_id,settlement_id,reason,actor_id)
      values(v_order.driver_id,-v_commission,'delivery_commission',p_idempotency_key,p_order_id,v_settlement_id,
        'عمولة توصيل مستحقة عن الطلب '||left(p_order_id::text,8),p_actor);
  end if;
  update public.orders set status='settled' where id=p_order_id;
  insert into public.order_events(order_id,actor_id,event_type,details)
    values(p_order_id,p_actor,'cash_settled',jsonb_build_object('settlement_id',v_settlement_id,
      'purchase_amount_minor',v_order.purchase_amount_minor,'delivery_fee_minor',v_order.delivery_fee_minor,
      'loyalty_discount_minor',v_order.loyalty_discount_minor,'cash_collected_minor',v_collected,
      'commission_before_discount_minor',v_full_commission,
      'commission_minor',v_commission,'commission_collection','driver_pays_admin_after_delivery',
      'discount_paid_by','company_commission_first',
      'commission_due_after_settlement',greatest(0,-(v_balance-v_commission)),
      'driver_earning_minor',v_earning));
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
    values(p_actor,'settle_cash_order','order',p_order_id::text,'تسوية تلقائية عند تسليم الطلب',
      jsonb_build_object('status','delivered'),jsonb_build_object('status','settled','settlement_id',v_settlement_id,
        'customer_cash_collected_minor',v_collected,'loyalty_discount_minor',v_order.loyalty_discount_minor,
        'commission_before_discount_minor',v_full_commission,
        'commission_minor',v_commission,'driver_earning_minor',v_earning,
        'idempotency_key',p_idempotency_key));
  return v_balance-v_commission;
end;
$$;
revoke all on function private.settle_order_cash(uuid,uuid,uuid) from public,anon,authenticated;
