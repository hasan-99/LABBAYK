-- Store-order delivery pricing now uses the ROAD distance (from OpenRouteService), not the straight line.
-- This file is a proposal to apply by hand, after 20261211100000; it has not been run against any live Supabase project.
--
-- How an order gets priced:
--   1. create_store_order() creates the order as before and only snapshots the shop pin on it (status stays "requested").
--   2. Right after, the customer's app calls the edge function price-store-order. The function asks OpenRouteService for
--      the driving distance and hands it to service_price_store_order() below (service role only).
--   3. If the routing service is down, slow or refuses, the function sends the straight-line distance x 1.3 instead
--      (source = 'estimate'), so the order is never held up.
--   4. Safety net: if the function never ran at all (customer lost the connection, edge function not deployed), a sweep
--      prices any store order still unpriced after 45 seconds with the same estimate. It runs every minute through pg_cron
--      and, where pg_cron is missing, whenever an administrator's or a customer's app calls price_pending_store_orders().
-- The rule itself is unchanged: under 3 km 15,000 and straight to the drivers; 3 to 5 km 20,000 and straight to the drivers;
-- over 5 km (or no pins) the administrators price it and are told the distance.

alter table public.orders
  add column if not exists delivery_distance_source text check (delivery_distance_source is null or delivery_distance_source in ('road', 'estimate'));
grant select (delivery_distance_source) on public.orders to authenticated;

-- ---------------------------------------------------------------- the pricing core (distance is now an input)
create or replace function private.price_store_order_by_distance(p_order_id uuid, p_meters integer, p_source text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
  v_fee bigint;
  v_rate integer;
  v_version integer;
  v_count integer;
  v_event bigint;
  v_km text;
  v_how text;
begin
  if p_meters is null or p_meters < 0 or p_source not in ('road', 'estimate') then raise exception 'Invalid distance'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.store_id is null then return; end if;
  -- only an order nobody has priced yet: a retry, the sweep and the edge function can all arrive; the first one wins
  if v_order.status <> 'requested' or v_order.driver_id is not null or v_order.delivery_quote_set_at is not null
     or v_order.delivery_distance_source is not null then return; end if;

  select * into v_store from public.stores where id = v_order.store_id;
  if not found or v_store.latitude is null or v_order.dropoff_latitude is null then return; end if;

  update public.orders
    set pickup_latitude = v_store.latitude, pickup_longitude = v_store.longitude,
        delivery_distance_m = p_meters, delivery_distance_source = p_source
    where id = p_order_id;
  v_km := replace(to_char(p_meters / 1000.0, 'FM990.0'), '.', '٫');
  v_how := case when p_source = 'road' then 'بالطريق' else 'تقريبية' end;

  if p_meters > 5000 then
    -- too far for a fixed price: the administrators price it and are told how far it is
    insert into public.order_events(order_id, actor_id, event_type, details)
      values (p_order_id, v_order.customer_id, 'store_order_attention', jsonb_build_object('reason', 'far', 'distance_m', p_meters, 'source', p_source))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, p_order_id, v_event, 'store_order_attention', 'طلب من متجر بعيد — حدد السعر',
        'طلب #' || left(p_order_id::text, 6) || ' من ' || v_store.name || ': المسافة حوالي ' || v_km || ' كم ' || v_how || ' (أكثر من 5 كم). حدد أجرة التوصيل وأرسله للسائقين.'
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    return;
  end if;

  v_fee := case when p_meters < 3000 then 15000 else 20000 end;
  select rate_basis_points, version into v_rate, v_version from public.commission_policies where id = 1;
  if not found then return; end if; -- commission policy not set: leave it to the administrators, as the manual flow would refuse too

  update public.orders set delivery_fee_minor = v_fee, base_fee_minor = 0, zone_surcharge_minor = 0, pricing_rule_version = 0,
      delivery_quote_set_at = now(), delivery_quote_set_by = null, delivery_pricing_mode = 'auto_distance',
      commission_rate_basis_points = coalesce(commission_rate_basis_points, v_rate),
      commission_policy_version = coalesce(commission_policy_version, v_version), status = 'quoted'
    where id = p_order_id returning * into v_order;
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_order.customer_id, 'delivery_quote_set', jsonb_build_object(
      'delivery_fee_minor', v_fee, 'reason', 'تسعير تلقائي حسب المسافة', 'customer_approval_required', false,
      'pricing_mode', 'auto_distance', 'distance_m', p_meters, 'distance_source', p_source));
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
    values (null, 'auto_price_store_order', 'order', p_order_id::text, 'تسعير تلقائي حسب المسافة',
      jsonb_build_object('delivery_fee_minor', 0, 'status', 'requested'),
      jsonb_build_object('delivery_fee_minor', v_fee, 'distance_m', p_meters, 'distance_source', p_source));

  select count(*) into v_count
  from public.driver_profiles dp join public.user_roles ur on ur.user_id = dp.user_id and ur.role = 'driver'
  where dp.review_status = 'approved' and dp.is_online;
  if v_count = 0 then
    -- priced, but nobody is online to receive it: the administrators dispatch it when a driver shows up (the usual button)
    insert into public.order_events(order_id, actor_id, event_type, details)
      values (p_order_id, v_order.customer_id, 'store_order_attention', jsonb_build_object('reason', 'no_drivers', 'distance_m', p_meters, 'delivery_fee_minor', v_fee))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, p_order_id, v_event, 'store_order_attention', 'طلب مسعّر بدون سائق متاح',
        'طلب #' || left(p_order_id::text, 6) || ' من ' || v_store.name || ' تسعّر تلقائياً (' || to_char(v_fee, 'FM999,999') || ' ل.س، ' || v_km || ' كم ' || v_how || ') بس ما في سائق متاح هلأ. أرسله لما يتوفر سائق.'
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    return;
  end if;

  insert into public.order_offers(order_id, driver_id, expires_at)
    select p_order_id, dp.user_id, now() + interval '10 minutes'
    from public.driver_profiles dp join public.user_roles ur on ur.user_id = dp.user_id and ur.role = 'driver'
    where dp.review_status = 'approved' and dp.is_online
    on conflict (order_id, driver_id) do update set status = 'pending', expires_at = excluded.expires_at, created_at = now(), responded_at = null
      where public.order_offers.status <> 'accepted';
  update public.orders set status = 'searching' where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_order.customer_id, 'offers_dispatched', jsonb_build_object(
      'eligible_driver_count', v_count, 'commission_rate_basis_points', v_order.commission_rate_basis_points,
      'dispatch_mode', 'all_available_drivers', 'first_accept_wins', true, 'pricing_mode', 'auto_distance'));
end;
$$;
revoke all on function private.price_store_order_by_distance(uuid, integer, text) from public, anon, authenticated;

-- The first version priced synchronously by straight line; it is replaced by the function above.
drop function if exists private.auto_price_store_order(uuid);

-- ---------------------------------------------------------------- called by the edge function (service role only)
create or replace function public.service_price_store_order(p_order_id uuid, p_meters integer, p_source text)
returns void language sql security definer set search_path = '' as $$
  select private.price_store_order_by_distance($1, $2, $3);
$$;
revoke all on function public.service_price_store_order(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.service_price_store_order(uuid, integer, text) to service_role;

-- ---------------------------------------------------------------- safety net
create or replace function private.price_pending_store_orders()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_order record; v_count integer := 0;
begin
  for v_order in
    select o.id, private.haversine_m(s.latitude, s.longitude, o.dropoff_latitude, o.dropoff_longitude) as straight_m
    from public.orders o join public.stores s on s.id = o.store_id
    where o.store_id is not null and o.status = 'requested' and o.driver_id is null
      and o.delivery_quote_set_at is null and o.delivery_distance_source is null
      and o.dropoff_latitude is not null and s.latitude is not null
      and o.created_at <= now() - interval '45 seconds' and o.created_at > now() - interval '2 days'
    order by o.created_at
    for update of o skip locked
    limit 50
  loop
    perform private.price_store_order_by_distance(v_order.id, ceil(v_order.straight_m * 1.3)::integer, 'estimate');
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function private.price_pending_store_orders() from public, anon, authenticated;

-- Callable by the apps as a fallback; it only prices orders that are already overdue and is idempotent.
create or replace function public.price_pending_store_orders()
returns integer language sql security definer set search_path = '' as $$ select private.price_pending_store_orders(); $$;
revoke all on function public.price_pending_store_orders() from public, anon;
grant execute on function public.price_pending_store_orders() to authenticated;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('price-pending-store-orders', '* * * * *', 'select private.price_pending_store_orders()');
exception when others then
  raise notice 'pg_cron is not available (%); overdue store orders are priced when the apps call price_pending_store_orders()', sqlerrm;
end;
$$;

-- ---------------------------------------------------------------- create_store_order: no pricing here any more
create or replace function public.create_store_order(
  p_store_id uuid, p_idempotency_key uuid, p_address_id uuid, p_request_text text,
  p_is_urgent boolean, p_loyalty_discount_tier_points integer
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store public.stores%rowtype; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  -- a retry of a request that already went through (the answer was lost on the way back)
  select id into v_id from public.orders where customer_id = auth.uid() and idempotency_key = p_idempotency_key and store_id = p_store_id;
  if v_id is not null then return v_id; end if;
  select * into v_store from public.stores where id = p_store_id and visible;
  if not found then raise exception 'Store is not available'; end if;
  if not exists (select 1 from public.store_owners where store_id = p_store_id) then raise exception 'Store is not available'; end if;
  if v_store.paused_until is not null and v_store.paused_until > now() then raise exception 'Store is not accepting orders'; end if;
  if not private.store_is_open(v_store.open_hour, v_store.close_hour) then raise exception 'Store is closed'; end if;
  v_id := private.create_customer_order(p_idempotency_key, p_address_id, p_request_text, p_is_urgent, p_loyalty_discount_tier_points);
  update public.orders
    set store_id = p_store_id, store_status = 'new', pickup_latitude = v_store.latitude, pickup_longitude = v_store.longitude
    where id = v_id and store_id is null;
  return v_id;
end;
$$;
