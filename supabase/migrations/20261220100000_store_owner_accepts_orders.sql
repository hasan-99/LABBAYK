-- Chosen shops accept their own orders.
--
-- The administration switches this on per shop (stores.owner_accepts_orders). Every other shop, and every
-- ordinary order, runs exactly as before.
--
-- For a shop with the switch on (and at least one linked owner):
--   1. The administration prices the delivery as usual. The order then goes to the shop's owners, not to drivers.
--      Their phones ring, and ring again every minute until someone answers (for one hour at most).
--   2. An owner accepts (price + 5/10/15/20 minutes) or rejects with a reason.
--        accepted: the customer and the administration are told the price and the time, and the order is offered
--                  to every online driver holding fewer than two orders.
--        rejected: the order stays with the administration, whose phones ring with the reason. The customer is told
--                  the shop apologised and that the administration is looking for a solution. The administration
--                  either continues it as an ordinary order (bought at the nearest shop) or cancels it with a reason.
--   3. No answer for 5 minutes: the administration is alerted, and can accept on the shop's behalf after calling.
--   4. No driver for 3 minutes after the shop accepted: the offer rings again at the drivers, and the
--      administration is alerted.
--   5. The owner presses "ready" (the driver is told). Then one press closes the handover: the owner's "handed to
--      the driver", or the driver's "collected and paid". The amount is the shop's price; the order goes straight to
--      "on the way".
--
-- Existing functions touched: private.admin_price_and_dispatch_checked (routes a shop order to its owners),
--   private.notify_store_order_picked (no second message to the customer), private.dispatch_expo_push_for_notification
--   (two more ringing types) and the order_event_notification trigger (two more event types it leaves alone).
-- Safe to run more than once.

begin;

-- ---------------------------------------------------------------- 1. columns
alter table public.stores add column if not exists owner_accepts_orders boolean not null default false;

alter table public.orders add column if not exists store_status text;
alter table public.orders add column if not exists store_prep_minutes smallint;
alter table public.orders add column if not exists store_price_minor bigint;
alter table public.orders add column if not exists store_responded_at timestamptz;
alter table public.orders add column if not exists store_ready_at timestamptz;
alter table public.orders add column if not exists store_reject_reason text;
alter table public.orders add column if not exists store_last_nag_at timestamptz;
alter table public.orders add column if not exists store_sent_at timestamptz;
alter table public.orders add column if not exists store_admin_alerted_at timestamptz;
alter table public.orders add column if not exists store_no_driver_alerted_at timestamptz;
alter table public.orders add column if not exists store_accepted_by_admin boolean not null default false;

-- Orders waiting for a shop, for the per-minute job.
create index if not exists orders_store_waiting_idx on public.orders (store_sent_at)
  where store_status = 'new' and status = 'quoted';

-- ---------------------------------------------------------------- 2. helpers
create or replace function private.store_takes_orders(p_store_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.stores s where s.id = p_store_id and s.owner_accepts_orders)
    and exists (select 1 from public.store_managers m where m.store_id = p_store_id)
$$;
revoke all on function private.store_takes_orders(uuid) from public, anon, authenticated;

create or replace function private.is_store_manager(p_store_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.store_managers m where m.store_id = p_store_id and m.user_id = (select auth.uid()))
$$;
revoke all on function private.is_store_manager(uuid) from public, anon, authenticated;

create or replace function private.store_money(p_minor bigint)
returns text language sql immutable set search_path = '' as $$
  select pg_catalog.btrim(pg_catalog.to_char(coalesce(p_minor, 0), 'FM999,999,999,990')) || ' ل.س'
$$;
revoke all on function private.store_money(bigint) from public, anon, authenticated;

-- Offers a shop order to every online approved driver holding fewer than two orders, all at once.
-- It writes no 'offers_dispatched' event: the caller's own event tells the customer what happened, once.
create or replace function private.offer_store_order_to_drivers(p_order_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  insert into public.order_offers(order_id, driver_id, expires_at)
    select p_order_id, dp.user_id, now() + interval '10 minutes'
    from public.driver_profiles dp
    join public.user_roles ur on ur.user_id = dp.user_id and ur.role = 'driver'
    where dp.review_status = 'approved' and dp.is_online
      and (select count(*) from public.orders b where b.driver_id = dp.user_id
            and b.status in ('accepted','assigned','shopping','awaiting_approval','purchased','delivering')) < 2
    on conflict (order_id, driver_id) do update set status = 'pending', expires_at = excluded.expires_at, created_at = now(), responded_at = null
      where public.order_offers.status <> 'accepted';
  get diagnostics v_count = row_count;
  update public.orders set status = 'searching', offers_widen_at = null where id = p_order_id;
  return v_count;
end;
$$;
revoke all on function private.offer_store_order_to_drivers(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 3. the administration switches a shop on or off
create or replace function public.admin_set_store_owner_accepts(p_store_id uuid, p_on boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_was boolean;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_store_id is null or p_on is null then raise exception 'Store and value are required'; end if;
  select owner_accepts_orders into v_was from public.stores where id = p_store_id for update;
  if not found then raise exception 'Store not found'; end if;
  if p_on and not exists (select 1 from public.store_managers where store_id = p_store_id) then
    raise exception 'Store has no owner';
  end if;
  if v_was is distinct from p_on then
    update public.stores set owner_accepts_orders = p_on where id = p_store_id;
    insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
      values (auth.uid(), 'set_store_owner_accepts', 'store', p_store_id::text,
        case when p_on then 'صاحب المحل بيقبل الطلبات' else 'الطلبات بتمشي بدون صاحب المحل' end,
        jsonb_build_object('owner_accepts_orders', v_was), jsonb_build_object('owner_accepts_orders', p_on));
  end if;
  return p_on;
end;
$$;
revoke all on function public.admin_set_store_owner_accepts(uuid, boolean) from public, anon;
grant execute on function public.admin_set_store_owner_accepts(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- 4. pricing sends the order to the shop
create or replace function private.send_order_to_store(p_order_id uuid, p_fee_minor bigint, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
  v_rate integer; v_version integer; v_event bigint; v_first boolean;
  v_reason text := coalesce(nullif(trim(p_reason), ''), 'تحديد أجرة التوصيل');
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_fee_minor is null or p_fee_minor not between 0 and 100000000 then raise exception 'Invalid delivery quote'; end if;
  if char_length(coalesce(trim(p_reason), '')) > 500 then raise exception 'Reason is too long'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status not in ('requested', 'quoted') or v_order.driver_id is not null or v_order.store_id is null then
    raise exception 'Order is not ready for pricing or dispatch';
  end if;
  select rate_basis_points, version into v_rate, v_version from public.commission_policies where id = 1;
  if not found then raise exception 'Set the commission policy before dispatching orders'; end if;

  v_first := v_order.store_status is null;
  update public.order_offers set status = 'expired', responded_at = now() where order_id = p_order_id and status = 'pending';
  update public.orders set delivery_fee_minor = p_fee_minor, base_fee_minor = 0, zone_surcharge_minor = 0,
    pricing_rule_version = 0, delivery_quote_set_at = now(), delivery_quote_set_by = v_actor,
    commission_rate_basis_points = coalesce(commission_rate_basis_points, v_rate),
    commission_policy_version = coalesce(commission_policy_version, v_version), status = 'quoted',
    offers_widen_at = null, store_status = 'new',
    store_sent_at = case when v_first then now() else store_sent_at end,
    store_last_nag_at = case when v_first then now() else store_last_nag_at end,
    -- priced but with no driver on purpose: the "nobody online" reminder is not for this order
    no_response_alerted_at = now()
    where id = p_order_id;

  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_actor, 'delivery_quote_set', jsonb_build_object(
      'delivery_fee_minor', p_fee_minor, 'reason', v_reason, 'customer_approval_required', false, 'sent_to_store', true));
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
    values (v_actor, 'set_order_delivery_quote', 'order', p_order_id::text, v_reason,
      jsonb_build_object('delivery_fee_minor', v_order.delivery_fee_minor, 'status', v_order.status),
      jsonb_build_object('delivery_fee_minor', p_fee_minor, 'sent_to_store', true));

  if v_first then
    insert into public.order_events(order_id, actor_id, event_type, details)
      values (p_order_id, v_actor, 'store_order_sent', jsonb_build_object('store_id', v_order.store_id))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select m.user_id, p_order_id, v_event, 'store_order_new', '🔔 طلب جديد',
        'وصلك طلب جديد #' || left(p_order_id::text, 6) || '. افتح التطبيق واقبلو أو ارفضو.'
      from public.store_managers m where m.store_id = v_order.store_id
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  end if;
  return -1;
end;
$$;
revoke all on function private.send_order_to_store(uuid, bigint, text) from public, anon, authenticated;

-- The pricing call the app uses. A shop order whose shop accepts its own orders goes to the shop; everything
-- else goes on to the ordinary pricing and dispatch, unchanged. (-1 = sent to the shop.)
create or replace function private.admin_price_and_dispatch_checked(
  p_order_id uuid, p_fee_minor bigint, p_driver_id uuid, p_reason text, p_expected_quote_at timestamptz
) returns integer language plpgsql security definer set search_path = ''
as $checked$
declare v_quote_at timestamptz; v_store uuid; v_store_status text; v_status text; v_driver uuid;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  select o.delivery_quote_set_at, o.store_id, o.store_status, o.status, o.driver_id
    into v_quote_at, v_store, v_store_status, v_status, v_driver
    from public.orders o where o.id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_quote_at is distinct from p_expected_quote_at then
    raise exception 'Order quote changed';
  end if;
  if v_store is not null and v_driver is null and v_status in ('requested', 'quoted') then
    if v_store_status = 'rejected' then raise exception 'Store rejected this order'; end if;
    if v_store_status = 'new' or (v_store_status is null and private.store_takes_orders(v_store)) then
      return private.send_order_to_store(p_order_id, p_fee_minor, p_reason);
    end if;
  end if;
  return private.admin_price_and_dispatch_order(p_order_id, p_fee_minor, p_driver_id, p_reason);
end;
$checked$;
revoke all on function private.admin_price_and_dispatch_checked(uuid,bigint,uuid,text,timestamptz) from public, anon;
grant execute on function private.admin_price_and_dispatch_checked(uuid,bigint,uuid,text,timestamptz) to authenticated;

-- ---------------------------------------------------------------- 5. the shop answers (or the administration for it)
create or replace function private.store_answer_order(
  p_order_id uuid, p_accept boolean, p_prep_minutes integer, p_price_minor bigint, p_reason text, p_by_admin boolean
) returns text language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
  v_store text; v_no text; v_event bigint; v_count integer; v_reason text := pg_catalog.btrim(coalesce(p_reason, ''));
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if p_by_admin then
    if not private.is_admin() then raise exception 'Administrator access required'; end if;
  elsif v_order.store_id is null or not private.is_store_manager(v_order.store_id) then
    raise exception 'Store owner access required';
  end if;
  if v_order.store_id is null or v_order.store_status is distinct from 'new' or v_order.status <> 'quoted' or v_order.driver_id is not null then
    raise exception 'Order is not waiting for the store';
  end if;
  select coalesce(s.name, 'المحل') into v_store from public.stores s where s.id = v_order.store_id;
  v_store := coalesce(v_store, 'المحل');
  v_no := left(p_order_id::text, 6);

  if coalesce(p_accept, false) then
    if p_prep_minutes is null or p_prep_minutes not in (5, 10, 15, 20) then raise exception 'Invalid preparation time'; end if;
    if p_price_minor is null or p_price_minor not between 1 and 100000000 then raise exception 'Invalid price'; end if;
    update public.orders set store_status = 'preparing', store_prep_minutes = p_prep_minutes, store_price_minor = p_price_minor,
      store_responded_at = now(), store_accepted_by_admin = p_by_admin, store_reject_reason = null,
      store_no_driver_alerted_at = null, no_response_alerted_at = null
      where id = p_order_id;
    v_count := private.offer_store_order_to_drivers(p_order_id);
    insert into public.order_events(order_id, actor_id, event_type, details)
      values (p_order_id, v_actor, 'store_accepted', jsonb_build_object(
        'store_id', v_order.store_id, 'prep_minutes', p_prep_minutes, 'price_minor', p_price_minor, 'by_admin', p_by_admin,
        'offered_driver_count', v_count))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select t.recipient_id, p_order_id, v_event, t.event_type, t.title, t.body
    from (
      select v_order.customer_id as recipient_id, 'store_accepted'::text as event_type, 'المحل قبل طلبك'::text as title,
        (v_store || ' قبل طلبك: ' || private.store_money(p_price_minor) || '، جاهز خلال ' || p_prep_minutes || ' دقيقة. عم ندوّر على سائق.')::text as body
      union all
      select ur.user_id, 'store_accepted_admin', 'المحل قبل الطلب',
        v_store || ' قبل الطلب #' || v_no || ': ' || private.store_money(p_price_minor) || '، جاهز خلال ' || p_prep_minutes || ' دقيقة.'
      from public.user_roles ur where ur.role = 'super_admin' and not p_by_admin
      union all
      select m.user_id, 'store_accepted_for_you', 'الإدارة قبلت الطلب عنك',
        'الإدارة قبلت الطلب #' || v_no || ' عنك: ' || private.store_money(p_price_minor) || '، خلال ' || p_prep_minutes || ' دقيقة. جهّزو واكبس «الطلب جاهز».'
      from public.store_managers m where m.store_id = v_order.store_id and p_by_admin
    ) t
    where t.recipient_id is not null and t.recipient_id is distinct from v_actor
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    return 'accepted';
  end if;

  if p_by_admin then raise exception 'Use cancel or continue for a rejection'; end if;
  if char_length(v_reason) not between 3 and 300 then raise exception 'A rejection reason is required'; end if;
  update public.orders set store_status = 'rejected', store_reject_reason = v_reason, store_responded_at = now()
    where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_actor, 'store_rejected', jsonb_build_object('store_id', v_order.store_id, 'reason', v_reason))
    returning id into v_event;
  insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
  select t.recipient_id, p_order_id, v_event, t.event_type, t.title, t.body
  from (
    select ur.user_id as recipient_id, 'store_rejected_admin'::text as event_type, '🔔 المحل رفض الطلب'::text as title,
      pg_catalog.left(v_store || ' رفض الطلب #' || v_no || '. السبب: ' || v_reason || '. افتح الطلب: كمّلو كطلب عادي أو الغيه.', 300)::text as body
    from public.user_roles ur where ur.role = 'super_admin'
    union all
    select v_order.customer_id, 'store_rejected', 'المحل اعتذر عن طلبك',
      pg_catalog.left(v_store || ' اعتذر عن طلبك. السبب: ' || v_reason || '. الإدارة عم تشوف حل وبتخبرك.', 300)
  ) t
  where t.recipient_id is not null and t.recipient_id is distinct from v_actor
  on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  return 'rejected';
end;
$$;
revoke all on function private.store_answer_order(uuid, boolean, integer, bigint, text, boolean) from public, anon, authenticated;

create or replace function public.my_store_respond_order(
  p_order_id uuid, p_accept boolean, p_prep_minutes integer default null, p_price_minor bigint default null, p_reason text default null
) returns text language sql security definer set search_path = '' as $$
  select private.store_answer_order(p_order_id, p_accept, p_prep_minutes, p_price_minor, p_reason, false)
$$;
revoke all on function public.my_store_respond_order(uuid, boolean, integer, bigint, text) from public, anon;
grant execute on function public.my_store_respond_order(uuid, boolean, integer, bigint, text) to authenticated;

create or replace function public.admin_accept_store_order(p_order_id uuid, p_prep_minutes integer, p_price_minor bigint)
returns text language sql security definer set search_path = '' as $$
  select private.store_answer_order(p_order_id, true, p_prep_minutes, p_price_minor, null, true)
$$;
revoke all on function public.admin_accept_store_order(uuid, integer, bigint) from public, anon;
grant execute on function public.admin_accept_store_order(uuid, integer, bigint) to authenticated;

-- ---------------------------------------------------------------- 6. after a rejection: continue as an ordinary order
create or replace function public.admin_continue_store_order(p_order_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.orders%rowtype; v_store text; v_event bigint; v_count integer;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.store_id is null or v_order.store_status is distinct from 'rejected' or v_order.status <> 'quoted' or v_order.driver_id is not null then
    raise exception 'Order is not waiting after a store rejection';
  end if;
  select coalesce(s.name, 'المحل') into v_store from public.stores s where s.id = v_order.store_id;
  v_store := coalesce(v_store, 'المحل');
  -- From here it is an ordinary order: no shop, the driver buys it and records what he paid.
  update public.orders set store_id = null, store_status = null, store_prep_minutes = null, store_price_minor = null,
    store_responded_at = null, store_ready_at = null, no_response_alerted_at = null
    where id = p_order_id;
  v_count := private.offer_store_order_to_drivers(p_order_id);
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_actor, 'store_order_continued', jsonb_build_object(
      'store_id', v_order.store_id, 'store_name', v_store, 'reason', v_order.store_reject_reason,
      'offered_driver_count', v_count))
    returning id into v_event;
  insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select v_order.customer_id, p_order_id, v_event, 'store_order_continued', 'طلبك كمّل من محل تاني',
      v_store || ' اعتذر عن طلبك، فكمّلناه من أقرب محل عندو نفس الأغراض. السعر بيتأكد بس يشتري السائق.'
    where v_order.customer_id is not null
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
    values (v_actor, 'continue_store_order', 'order', p_order_id::text, 'تكملة الطلب كطلب عادي بعد رفض المحل',
      jsonb_build_object('store_id', v_order.store_id, 'store_reject_reason', v_order.store_reject_reason),
      jsonb_build_object('status', 'searching', 'offered_driver_count', v_count));
  return v_count;
end;
$$;
revoke all on function public.admin_continue_store_order(uuid) from public, anon;
grant execute on function public.admin_continue_store_order(uuid) to authenticated;

-- ---------------------------------------------------------------- 7. ready, and the handover
create or replace function public.my_store_mark_order_ready(p_order_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.orders%rowtype; v_store text; v_event bigint;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.store_id is null or not private.is_store_manager(v_order.store_id) then
    raise exception 'Store owner access required';
  end if;
  if v_order.store_status in ('ready', 'picked') then return v_order.store_status; end if; -- a repeated press
  if v_order.store_status is distinct from 'preparing' or v_order.status not in ('searching', 'accepted', 'assigned', 'shopping') then
    raise exception 'Order is not being prepared';
  end if;
  update public.orders set store_status = 'ready', store_ready_at = now() where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_actor, 'store_ready', jsonb_build_object('store_id', v_order.store_id))
    returning id into v_event;
  if v_order.driver_id is not null then
    select coalesce(s.name, 'المحل') into v_store from public.stores s where s.id = v_order.store_id;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      values (v_order.driver_id, p_order_id, v_event, 'store_ready', 'الطلب جاهز عند المحل',
        'الطلب #' || left(p_order_id::text, 6) || ' جاهز عند ' || coalesce(v_store, 'المحل') || '. استلمو وادفع ' || private.store_money(v_order.store_price_minor) || '.')
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  end if;
  return 'ready';
end;
$$;
revoke all on function public.my_store_mark_order_ready(uuid) from public, anon;
grant execute on function public.my_store_mark_order_ready(uuid) to authenticated;

-- One press from either side: the driver has the order and has paid the shop its price.
create or replace function private.store_order_collected(p_order_id uuid, p_by text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.orders%rowtype; v_store text; v_driver text; v_event bigint; v_no text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.store_id is null then raise exception 'Store order not found'; end if;
  if p_by = 'store' then
    if not private.is_store_manager(v_order.store_id) then raise exception 'Store owner access required'; end if;
  elsif v_order.driver_id is distinct from v_actor then
    raise exception 'Assigned order not found';
  elsif not exists (select 1 from public.driver_profiles where user_id = v_actor and review_status = 'approved') then
    raise exception 'Approved driver required';
  end if;
  -- a repeated press, or the other side pressed first
  if v_order.store_status = 'picked' and v_order.status in ('purchased', 'delivering', 'delivered', 'settled') then return 'collected'; end if;
  if v_order.store_status not in ('preparing', 'ready') or v_order.store_price_minor is null then
    raise exception 'Order is not being prepared';
  end if;
  if v_order.driver_id is null or v_order.status not in ('accepted', 'assigned', 'shopping') then
    raise exception 'No driver has this order yet';
  end if;
  update public.orders set purchase_amount_minor = store_price_minor, purchase_approved_at = now(), purchased_at = now(),
    status = 'delivering', store_status = 'picked', store_ready_at = coalesce(store_ready_at, now())
    where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_order.driver_id, 'purchase_completed', jsonb_build_object('purchase_amount_minor', v_order.store_price_minor));
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_actor, 'store_picked', jsonb_build_object(
      'store_id', v_order.store_id, 'price_minor', v_order.store_price_minor, 'confirmed_by', p_by))
    returning id into v_event;
  -- the driver is the one on the road, whoever pressed
  insert into public.order_events(order_id, actor_id, event_type) values (p_order_id, v_order.driver_id, 'delivery_started');

  select coalesce(s.name, 'المحل') into v_store from public.stores s where s.id = v_order.store_id;
  v_store := coalesce(v_store, 'المحل');
  v_no := left(p_order_id::text, 6);
  if p_by = 'store' then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      values (v_order.driver_id, p_order_id, v_event, 'store_handed', 'المحل سلّمك الطلب',
        v_store || ' سجّل إنو سلّمك الطلب #' || v_no || ' وقبض ' || private.store_money(v_order.store_price_minor) || '. وصّلو للزبون.')
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  else
    select coalesce(nullif(btrim(p.display_name), ''), 'السائق') into v_driver from public.profiles p where p.id = v_order.driver_id;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select m.user_id, p_order_id, v_event, 'store_collected', 'السائق استلم الطلب',
        coalesce(v_driver, 'السائق') || ' استلم الطلب #' || v_no || ' ودفع ' || private.store_money(v_order.store_price_minor) || '.'
      from public.store_managers m where m.store_id = v_order.store_id
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  end if;
  return 'collected';
end;
$$;
revoke all on function private.store_order_collected(uuid, text) from public, anon, authenticated;

create or replace function public.my_store_hand_order(p_order_id uuid)
returns text language sql security definer set search_path = '' as $$ select private.store_order_collected(p_order_id, 'store') $$;
revoke all on function public.my_store_hand_order(uuid) from public, anon;
grant execute on function public.my_store_hand_order(uuid) to authenticated;

create or replace function public.driver_collect_store_order(p_order_id uuid)
returns text language sql security definer set search_path = '' as $$ select private.store_order_collected(p_order_id, 'driver') $$;
revoke all on function public.driver_collect_store_order(uuid) from public, anon;
grant execute on function public.driver_collect_store_order(uuid) to authenticated;

-- The pickup message. When the shop took part, the customer hears «طلبك بالطريق» from the delivery start
-- (written in the same moment), so only the administrators are told here.
create or replace function private.notify_store_order_picked()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_store_name text;
  v_no text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null or v_order.store_status is distinct from 'picked' then return new; end if;

  select s.name into v_store_name from public.stores s where s.id = v_order.store_id;
  v_no := left(v_order.id::text, 6);

  insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
  select target.recipient_id, new.order_id, new.id, target.event_type, target.title, target.body
  from (
    select v_order.customer_id as recipient_id, 'store_picked'::text as event_type,
      'السائق استلم طلبك'::text as title,
      'استلم السائق طلبك من ' || coalesce(v_store_name, 'المحل') || '، وعم يوصله لعندك.'::text as body
    where v_order.store_responded_at is null
    union
    select ur.user_id, 'store_picked_admin', 'السائق استلم طلب محل',
      'استلم السائق الطلب #' || v_no || ' من ' || coalesce(v_store_name, 'المحل') || '.'
    from public.user_roles ur where ur.role = 'super_admin'
  ) target
  where target.recipient_id is not null
  on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  return new;
end;
$$;
revoke all on function private.notify_store_order_picked() from public, anon, authenticated;

-- ---------------------------------------------------------------- 8. the shop hears about a driver and a cancellation
create or replace function private.notify_store_flow_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_driver text; v_no text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null then return new; end if;
  v_no := left(v_order.id::text, 6);
  if new.event_type in ('customer_cancelled', 'admin_cancelled') then
    if v_order.store_status not in ('new', 'preparing', 'ready') then return new; end if;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select m.user_id, new.order_id, new.id, 'store_order_cancelled', 'الطلب تلغى',
        'الطلب #' || v_no || ' تلغى.' || case when v_order.store_status = 'new' then '' else ' وقّف التحضير.' end
      from public.store_managers m where m.store_id = v_order.store_id and m.user_id is distinct from new.actor_id
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  elsif new.event_type = 'driver_accepted' then
    if v_order.store_status not in ('preparing', 'ready') then return new; end if;
    select coalesce(nullif(btrim(p.display_name), ''), 'سائق') into v_driver from public.profiles p where p.id = v_order.driver_id;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select m.user_id, new.order_id, new.id, 'store_driver_coming', 'سائق قبل الطلب',
        coalesce(v_driver, 'سائق') || ' قبل الطلب #' || v_no || ' وجاي لعندك.'
      from public.store_managers m where m.store_id = v_order.store_id and m.user_id is distinct from new.actor_id
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.notify_store_flow_event() from public, anon, authenticated;
drop trigger if exists store_flow_event_notification on public.order_events;
create trigger store_flow_event_notification
after insert on public.order_events
for each row when (new.event_type in ('customer_cancelled', 'admin_cancelled', 'driver_accepted'))
execute function private.notify_store_flow_event();

-- ---------------------------------------------------------------- 9. the per-minute job
create or replace function private.nag_store_orders()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_order record; v_event bigint; v_count integer := 0; v_minutes integer; v_no text;
begin
  -- a. the shop has not answered: ring its owners again; after 5 minutes tell the administrators once
  for v_order in
    select o.id, o.store_id, o.store_sent_at, o.store_admin_alerted_at, coalesce(s.name, 'المحل') as store_name
    from public.orders o left join public.stores s on s.id = o.store_id
    where o.store_status = 'new' and o.status = 'quoted' and o.driver_id is null and o.store_id is not null
      and o.store_sent_at is not null and o.store_sent_at > now() - interval '60 minutes'
      and coalesce(o.store_last_nag_at, o.store_sent_at) <= now() - interval '55 seconds'
    order by o.store_sent_at
    for update of o skip locked
  loop
    v_minutes := greatest(1, floor(extract(epoch from now() - v_order.store_sent_at) / 60)::integer);
    v_no := left(v_order.id::text, 6);
    insert into public.order_events(order_id, event_type, details)
      values (v_order.id, 'store_unanswered', jsonb_build_object('store_id', v_order.store_id, 'minutes', v_minutes))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select m.user_id, v_order.id, v_event, 'store_unanswered', '🔔 طلب ناطر ردّك',
        'الطلب #' || v_no || ' ناطر ردّك من ' || v_minutes || ' دقيقة. اقبلو أو ارفضو.'
      from public.store_managers m where m.store_id = v_order.store_id
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    if v_order.store_admin_alerted_at is null and v_order.store_sent_at <= now() - interval '5 minutes' then
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
        select ur.user_id, v_order.id, v_event, 'store_unanswered_admin', '🔔 المحل ما رد عالطلب',
          v_order.store_name || ' ما رد عالطلب #' || v_no || ' من 5 دقايق. تواصل معو، أو اقبل الطلب عنو.'
        from public.user_roles ur where ur.role = 'super_admin'
        on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
      update public.orders set store_admin_alerted_at = now(), store_last_nag_at = now() where id = v_order.id;
    else
      update public.orders set store_last_nag_at = now() where id = v_order.id;
    end if;
    v_count := v_count + 1;
  end loop;

  -- b. the shop accepted but no driver took the order for 3 minutes: ring the drivers again, tell the administrators
  for v_order in
    select o.id, coalesce(s.name, 'المحل') as store_name
    from public.orders o left join public.stores s on s.id = o.store_id
    where o.store_status in ('preparing', 'ready') and o.status = 'searching' and o.driver_id is null
      and o.store_responded_at is not null and o.store_responded_at <= now() - interval '3 minutes'
      and o.store_responded_at > now() - interval '60 minutes'
      and o.store_no_driver_alerted_at is null
    for update of o skip locked
  loop
    v_no := left(v_order.id::text, 6);
    insert into public.order_events(order_id, event_type, details)
      values (v_order.id, 'no_driver_response', jsonb_build_object('reason', 'store_order_three_minutes'))
      returning id into v_event;
    -- drivers who already have the offer: a second ring, and more time to answer
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select oo.driver_id, v_order.id, v_event, 'offer_received', '🔔 طلب لسا بلا سائق',
        'الطلب من ' || v_order.store_name || ' لسا ناطر سائق. افتح العروض واقبلو.'
      from public.order_offers oo where oo.order_id = v_order.id and oo.status = 'pending' and oo.expires_at > now()
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.order_offers set expires_at = now() + interval '10 minutes'
      where order_id = v_order.id and status = 'pending' and expires_at > now();
    -- drivers who came online since, or whose offer ran out (a driver who said no is left alone)
    insert into public.order_offers(order_id, driver_id, expires_at)
      select v_order.id, dp.user_id, now() + interval '10 minutes'
      from public.driver_profiles dp
      join public.user_roles ur on ur.user_id = dp.user_id and ur.role = 'driver'
      where dp.review_status = 'approved' and dp.is_online
        and (select count(*) from public.orders b where b.driver_id = dp.user_id
              and b.status in ('accepted','assigned','shopping','awaiting_approval','purchased','delivering')) < 2
      on conflict (order_id, driver_id) do update set status = 'pending', expires_at = excluded.expires_at, created_at = now(), responded_at = null
        where public.order_offers.status = 'expired'
          or (public.order_offers.status = 'pending' and public.order_offers.expires_at <= now());
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, v_order.id, v_event, 'no_driver_response', 'طلب محل ما حدا قبلو',
        'ما حدا من السائقين قبل الطلب #' || v_no || ' من ' || v_order.store_name || ' من 3 دقايق. رنّينا عليهن مرة تانية. أسندو لسائق إذا لزم.'
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.orders set store_no_driver_alerted_at = now() where id = v_order.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function private.nag_store_orders() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('nag-store-orders');
exception when others then null;
end;
$$;
do $$
begin
  perform cron.schedule('nag-store-orders', '* * * * *', 'select private.nag_store_orders()');
exception when others then
  raise notice 'pg_cron is not available: the per-minute shop reminders are not scheduled';
end;
$$;

-- ---------------------------------------------------------------- 10. what each screen reads
-- The shop owner's orders: the open ones, and the last day's finished ones. No customer details.
create or replace function public.my_store_orders()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'store_id', s.id,
    'enabled', s.owner_accepts_orders,
    'now', now(),
    'orders', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'request_text', o.request_text, 'is_urgent', o.is_urgent,
        'status', o.status, 'store_status', o.store_status,
        'prep_minutes', o.store_prep_minutes, 'price_minor', o.store_price_minor,
        'sent_at', o.store_sent_at, 'responded_at', o.store_responded_at, 'ready_at', o.store_ready_at,
        'reject_reason', o.store_reject_reason, 'by_admin', o.store_accepted_by_admin,
        'driver_name', (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = o.driver_id),
        'has_driver', o.driver_id is not null
      ) order by o.store_sent_at desc)
      from public.orders o
      where o.store_id = s.id and o.store_sent_at is not null
        and o.store_status in ('new', 'preparing', 'ready', 'picked', 'rejected')
        and (
          (o.store_status in ('new', 'preparing', 'ready') and o.status in ('quoted', 'searching', 'accepted', 'assigned', 'shopping'))
          or o.store_sent_at > now() - interval '24 hours'
        )
    ), '[]'::jsonb))
  from public.stores s
  where s.id = (select private.managed_store_id())
$$;
revoke all on function public.my_store_orders() from public, anon;
grant execute on function public.my_store_orders() to authenticated;

-- The driver: the shop's price and time for his own orders and the offers waiting for him.
create or replace function public.driver_store_flow()
returns table(order_id uuid, store_status text, prep_minutes smallint, price_minor bigint, responded_at timestamptz, ready_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.id, o.store_status, o.store_prep_minutes, o.store_price_minor, o.store_responded_at, o.store_ready_at
  from public.orders o
  where o.store_id is not null and o.store_status in ('preparing', 'ready') and o.store_price_minor is not null
    and o.status not in ('cancelled', 'delivered', 'settled')
    and (o.driver_id = auth.uid()
      or exists (select 1 from public.order_offers f
        where f.order_id = o.id and f.driver_id = auth.uid() and f.status = 'pending' and f.expires_at > now()))
$$;
revoke all on function public.driver_store_flow() from public, anon;
grant execute on function public.driver_store_flow() to authenticated;

-- ---------------------------------------------------------------- 11. the general order message leaves the new events alone
do $$
declare v_def text; v_new text; v_name text;
begin
  foreach v_name in array array['store_order_sent', 'store_order_continued'] loop
    select pg_catalog.pg_get_triggerdef(t.oid) into v_def
    from pg_catalog.pg_trigger t
    where t.tgrelid = 'public.order_events'::regclass and t.tgname = 'order_event_notification' and not t.tgisinternal;
    if v_def is null then raise exception 'Trigger order_event_notification not found'; end if;
    if v_def like '%''' || v_name || '''%' then continue; end if;
    v_new := pg_catalog.replace(v_def, '<> ALL (ARRAY[', '<> ALL (ARRAY[''' || v_name || '''::text, ');
    if v_new = v_def then raise exception 'Trigger order_event_notification has an unexpected condition'; end if;
    drop trigger order_event_notification on public.order_events;
    execute v_new;
  end loop;
end $$;

-- ---------------------------------------------------------------- 12. which messages ring
create or replace function private.dispatch_expo_push_for_notification()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_messages jsonb;
  v_urgent boolean := new.event_type in ('store_order_new', 'store_unanswered', 'store_both_accepted', 'store_order_cancelled', 'no_driver_response', 'order_requested', 'offer_received', 'order_waiting_price', 'order_delay_admin_delivery', 'order_transferred_to_you', 'store_rejected_admin', 'store_unanswered_admin');
begin
  select coalesce(
    jsonb_agg(jsonb_build_object(
      'to', devices.expo_push_token,
      'title', new.title,
      'body', new.body,
      'sound', case when v_urgent then 'order_ring.wav' else 'default' end,
      'priority', 'high',
      'ttl', case when v_urgent then 3600 else 1800 end,
      'channelId', case when v_urgent then 'urgent_ring' else 'order_alerts' end,
      'interruptionLevel', case when v_urgent then 'time-sensitive' else 'active' end,
      'data', jsonb_build_object('notificationId', new.id::text, 'orderId', new.order_id::text, 'eventType', new.event_type)
    )),
    '[]'::jsonb
  )
  into v_messages
  from (select expo_push_token from public.push_tokens where user_id = new.recipient_id order by updated_at desc limit 20) as devices;
  if jsonb_array_length(v_messages) = 0 then return new; end if;
  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    body := v_messages,
    headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  raise warning 'Push dispatch failed for notification %: %', new.id, sqlerrm;
  return new;
end;
$$;

notify pgrst, 'reload schema';

commit;
