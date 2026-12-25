-- «طلب هاتفي»: an admin writes down an order a customer gave by a call or a voice message.
--
-- Most people in the villages still phone their order in. Until now the admin had nowhere to put such an
-- order, so it never reached the drivers through the app. The admin now enters the caller's number, where
-- to deliver and what they want; from there it is an order like any other: the admin sets the delivery
-- fee, it goes to the drivers, a driver delivers it and the cash is settled as usual.
--
-- The caller may have no account, and an order must belong to one. A phone order therefore belongs to the
-- admin who wrote it down, and is marked (orders.phone_order). Its address row carries the caller's number
-- and place; it is stored as an old copy (archived_at) so it never shows among the admin's own addresses.
--
-- What is meant for a customer's own account must not land on the admin's:
--   - the limit of 3 open orders per customer does not count or stop phone orders;
--   - a phone order is never one of the welcome free deliveries and never uses a delivery gift;
--   - delivering it earns no loyalty point.
-- The admin who wrote it down does get the customer's notices for it (driver accepted, on the way,
-- delivered), which is how they follow it for the caller.
--
-- Everything here is added; nothing is removed and no existing order changes. Two existing functions are
-- restated with one line added each (marked below). App versions that do not know phone orders are not
-- affected.

alter table public.orders add column if not exists phone_order boolean not null default false;
grant select (phone_order) on public.orders to authenticated;

-- 1. The open-order limit: the function of 20261217110000 with one check added at the top, and phone orders
--    left out of the count.
create or replace function private.enforce_customer_open_order_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_open integer;
begin
  -- A phone order is written by an admin under the admin's own account: the limit is for a customer's own orders.
  if new.phone_order then return new; end if;
  -- One customer's new orders are counted one at a time, so several sent at the same moment cannot all pass.
  perform pg_advisory_xact_lock(hashtextextended('open-orders:' || new.customer_id::text, 0));
  -- A repeat of a request that already went through is not a new order; the insert itself leaves it alone.
  if exists (
    select 1 from public.orders o
    where o.customer_id = new.customer_id and o.idempotency_key = new.idempotency_key
  ) then
    return new;
  end if;
  select count(1) into v_open
  from public.orders o
  where o.customer_id = new.customer_id and not o.phone_order
    and o.status in ('requested','quoted','searching','accepted','assigned','shopping','awaiting_approval','purchased','delivering');
  if v_open >= 3 then
    raise exception 'Customer open order limit reached';
  end if;
  return new;
end;
$function$;

-- 2. No welcome free delivery, no gift. Runs after orders_apply_loyalty_discount (triggers fire in name ---
--    order), so that function stays as it is.
create or replace function private.phone_order_takes_no_customer_offer()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.welcome_free_delivery := false;
  new.personal_delivery_gift_id := null;
  new.loyalty_discount_minor := 0;
  return new;
end;
$$;
revoke all on function private.phone_order_takes_no_customer_offer() from public, anon, authenticated;
drop trigger if exists zz_phone_order_no_customer_offer on public.orders;
create trigger zz_phone_order_no_customer_offer
  before insert on public.orders
  for each row when (new.phone_order) execute function private.phone_order_takes_no_customer_offer();

-- 3. No loyalty point: the function of 20261124090531 with one condition added. ----------------------------
create or replace function private.apply_customer_loyalty_status_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_inserted integer; v_event_id bigint;
begin
  -- Earn once, when the order is first delivered. 'settled' is not an earning moment and a
  -- settlement reversal (settled -> delivered) never earns, so the offer state at delivery decides.
  if old.status is distinct from new.status and new.status = 'delivered' and old.status <> 'settled' and new.customer_id is not null
     and not new.phone_order
     and coalesce((select loyalty_enabled from public.app_offers where id = 1), true) then
    insert into public.customer_loyalty_accounts(customer_id) values(new.customer_id) on conflict(customer_id) do nothing;
    insert into public.customer_loyalty_ledger(customer_id,order_id,event_type,points_delta)
      values(new.customer_id,new.id,'earned',1) on conflict(order_id,event_type) where order_id is not null do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted > 0 then
      update public.customer_loyalty_accounts set points_balance=points_balance+1,
        lifetime_points_earned=lifetime_points_earned+1,updated_at=now() where customer_id=new.customer_id;
      insert into public.order_events(order_id,actor_id,event_type,details)
        values(new.id,new.driver_id,'loyalty_point_earned',jsonb_build_object('points',1)) returning id into v_event_id;
      delete from public.notifications where source_event_id=v_event_id and recipient_id is distinct from new.customer_id;
      update public.notifications set title='كسبت نقطة لَبّيك',body='أضفنا نقطة إلى رصيدك بعد اكتمال الطلب.'
        where recipient_id=new.customer_id and source_event_id=v_event_id;
    end if;
  end if;
  if old.status is distinct from new.status and new.status='cancelled' and new.loyalty_points_redeemed>0 and new.customer_id is not null then
    insert into public.customer_loyalty_accounts(customer_id) values(new.customer_id) on conflict(customer_id) do nothing;
    insert into public.customer_loyalty_ledger(customer_id,order_id,event_type,points_delta)
      values(new.customer_id,new.id,'refund',new.loyalty_points_redeemed)
      on conflict(order_id,event_type) where order_id is not null do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted > 0 then
      update public.customer_loyalty_accounts set points_balance=points_balance+new.loyalty_points_redeemed,updated_at=now()
        where customer_id=new.customer_id;
      insert into public.order_events(order_id,actor_id,event_type,details)
        values(new.id,auth.uid(),'loyalty_points_refunded',jsonb_build_object('points',new.loyalty_points_redeemed)) returning id into v_event_id;
      delete from public.notifications where source_event_id=v_event_id and recipient_id is distinct from new.customer_id;
      insert into public.notifications(recipient_id,order_id,source_event_id,event_type,title,body)
        values(new.customer_id,new.id,v_event_id,'loyalty_points_refunded','رجعت نقاطك إلى رصيدك','رجعنا لك '||new.loyalty_points_redeemed||' نقاط لَبّيك اللي استخدمتها لأن الطلب انلغى.')
        on conflict(recipient_id,source_event_id) where source_event_id is not null
        do update set title=excluded.title,body=excluded.body;
    end if;
  end if;
  return new;
end;
$$;

-- 4. The admin writes the order down. ------------------------------------------------------------------------
create or replace function public.admin_create_phone_order(
  p_idempotency_key uuid,
  p_customer_phone text,
  p_city text,
  p_neighborhood text,
  p_landmark text,
  p_request_text text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := (select auth.uid());
  v_phone text := pg_catalog.btrim(coalesce(p_customer_phone, ''));
  v_city text := pg_catalog.btrim(coalesce(p_city, ''));
  v_neighborhood text := pg_catalog.btrim(coalesce(p_neighborhood, ''));
  v_landmark text := nullif(pg_catalog.btrim(coalesce(p_landmark, '')), '');
  v_request text := pg_catalog.btrim(coalesce(p_request_text, ''));
  v_address uuid;
  v_order uuid;
begin
  if v_admin is null or not private.is_admin() then
    raise insufficient_privilege using message = 'Admin access required';
  end if;
  if p_idempotency_key is null then raise exception 'Request key is required'; end if;
  if pg_catalog.char_length(v_request) not between 1 and 4000 then raise exception 'Invalid request'; end if;
  if v_phone !~ '^[+]?[0-9]{7,15}$' then raise exception 'Invalid customer phone'; end if;
  if pg_catalog.char_length(v_city) not between 2 and 100 then raise exception 'Invalid city'; end if;
  if pg_catalog.char_length(v_neighborhood) not between 1 and 100 then raise exception 'Invalid neighborhood'; end if;
  if v_landmark is not null and pg_catalog.char_length(v_landmark) > 160 then raise exception 'Invalid landmark'; end if;

  -- The same tap sent twice (a slow connection, a second press) is one order.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('phone-order:' || v_admin::text, 0));
  select id into v_order from public.orders where customer_id = v_admin and idempotency_key = p_idempotency_key;
  if v_order is not null then return v_order; end if;

  insert into public.addresses (user_id, zone_id, label, governorate, city, neighborhood, landmark, contact_phone, is_default, archived_at)
  values (v_admin, null, 'طلب هاتفي', 'ريف دمشق', v_city, v_neighborhood, v_landmark, v_phone, false, pg_catalog.now())
  returning id into v_address;

  insert into public.orders (
    customer_id, address_id, zone_id, idempotency_key, request_text, delivery_fee_minor,
    base_fee_minor, zone_surcharge_minor, pricing_rule_version, is_urgent,
    loyalty_points_redeemed, loyalty_discount_tier_points, phone_order
  ) values (
    v_admin, v_address, null, p_idempotency_key, v_request, 0,
    0, 0, 0, false, 0, 0, true
  ) returning id into v_order;

  insert into public.order_events (order_id, actor_id, event_type, details)
  values (v_order, v_admin, 'order_requested', pg_catalog.jsonb_build_object(
    'delivery_quote_status', 'pending', 'pricing_mode', 'admin_set', 'is_urgent', false,
    'loyalty_points_redeemed', 0, 'loyalty_discount_tier_points', 0, 'phone_order', true));
  return v_order;
end;
$$;
revoke all on function public.admin_create_phone_order(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.admin_create_phone_order(uuid, text, text, text, text, text) to authenticated;
