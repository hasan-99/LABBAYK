-- Map pins, automatic delivery pricing for partner-store orders, and live driver location.
-- This file is a proposal to apply by hand; it has not been run against any live Supabase project.
--
-- Pricing rule for orders placed from a partner store (straight-line distance, store -> customer's pinned home):
--     under 3 km        : delivery fee 15,000, sent straight to every available driver (no admin action)
--     3 km up to 5 km   : delivery fee 20,000, sent straight to every available driver (no admin action)
--     over 5 km         : the order stays "requested" for the administrators, who are told the distance
-- Anything else keeps working exactly as before: ordinary orders (no store) are priced by an administrator, and a store
-- order whose store or customer address has no pin (older app versions) also falls back to the administrator.
--
-- What changes in the database:
--   1. stores.latitude / longitude          (the shop's pin; the owner sets it once and every order reuses it)
--   2. orders snapshot columns              (store pin, customer pin and distance as they were when the order was placed)
--   3. private.haversine_m()                (distance in metres)
--   4. create_store_order()                 (same checks as before, then prices and dispatches automatically when it can)
--   5. store_set_location()                 (owner pins the shop)
--   6. driver_locations + two RPCs          (driver reports position while an order is active; only that order's customer reads it)

-- ---------------------------------------------------------------- 1. store pin
alter table public.stores
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;
alter table public.stores drop constraint if exists stores_location_check;
alter table public.stores add constraint stores_location_check check (
  (latitude is null) = (longitude is null)
  and (latitude is null or (latitude between -90 and 90 and longitude between -180 and 180))
);

-- ---------------------------------------------------------------- 2. order snapshots
alter table public.orders
  add column if not exists pickup_latitude double precision,
  add column if not exists pickup_longitude double precision,
  add column if not exists dropoff_latitude double precision,
  add column if not exists dropoff_longitude double precision,
  add column if not exists delivery_distance_m integer check (delivery_distance_m is null or delivery_distance_m >= 0),
  add column if not exists delivery_pricing_mode text check (delivery_pricing_mode is null or delivery_pricing_mode in ('auto_distance'));
-- Orders are readable by column; rows are still limited by the existing row-level policies (customer, driver, admin, store owner).
grant select (pickup_latitude, pickup_longitude, dropoff_latitude, dropoff_longitude, delivery_distance_m, delivery_pricing_mode)
  on public.orders to authenticated;

-- Every new order remembers where the customer's pin was when it was placed (later edits of the address do not move it).
create or replace function private.snapshot_order_dropoff()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.dropoff_latitude is null and new.address_id is not null then
    select a.latitude, a.longitude into new.dropoff_latitude, new.dropoff_longitude
    from public.addresses a where a.id = new.address_id;
  end if;
  return new;
end;
$$;
revoke all on function private.snapshot_order_dropoff() from public, anon, authenticated;
drop trigger if exists orders_snapshot_dropoff on public.orders;
create trigger orders_snapshot_dropoff before insert on public.orders
  for each row execute function private.snapshot_order_dropoff();

-- ---------------------------------------------------------------- 3. distance
create or replace function private.haversine_m(p_lat1 double precision, p_lon1 double precision, p_lat2 double precision, p_lon2 double precision)
returns integer language sql immutable parallel safe set search_path = '' as $$
  select round(2 * 6371000 * asin(least(1.0, sqrt(
    power(sin(radians(p_lat2 - p_lat1) / 2), 2)
    + cos(radians(p_lat1)) * cos(radians(p_lat2)) * power(sin(radians(p_lon2 - p_lon1) / 2), 2)
  ))))::integer
$$;
revoke all on function private.haversine_m(double precision, double precision, double precision, double precision) from public, anon;
grant execute on function private.haversine_m(double precision, double precision, double precision, double precision) to authenticated;

-- ---------------------------------------------------------------- 4. automatic pricing for store orders
-- Called only from create_store_order, right after the order exists. Never raises: whatever it cannot do, the order simply
-- stays "requested" and an administrator prices it as before.
create or replace function private.auto_price_store_order(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_store public.stores%rowtype;
  v_dist integer;
  v_fee bigint;
  v_rate integer;
  v_version integer;
  v_count integer;
  v_event bigint;
  v_km text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.store_id is null then return; end if;
  -- only an order that nobody has priced yet (also keeps a retried request from pricing twice)
  if v_order.status <> 'requested' or v_order.driver_id is not null or v_order.delivery_quote_set_at is not null then return; end if;

  select * into v_store from public.stores where id = v_order.store_id;
  if not found or v_store.latitude is null or v_order.dropoff_latitude is null then return; end if;

  v_dist := private.haversine_m(v_store.latitude, v_store.longitude, v_order.dropoff_latitude, v_order.dropoff_longitude);
  update public.orders
    set pickup_latitude = v_store.latitude, pickup_longitude = v_store.longitude, delivery_distance_m = v_dist
    where id = p_order_id;
  v_km := replace(to_char(v_dist / 1000.0, 'FM990.0'), '.', '٫');

  if v_dist > 5000 then
    -- too far for a fixed price: the administrators price it and are told how far it is
    insert into public.order_events(order_id, actor_id, event_type, details)
      values (p_order_id, v_order.customer_id, 'store_order_attention', jsonb_build_object('reason', 'far', 'distance_m', v_dist))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, p_order_id, v_event, 'store_order_attention', 'طلب من متجر بعيد — حدد السعر',
        'طلب #' || left(p_order_id::text, 6) || ' من ' || v_store.name || ': المسافة حوالي ' || v_km || ' كم (أكثر من 5 كم). حدد أجرة التوصيل وأرسله للسائقين.'
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    return;
  end if;

  v_fee := case when v_dist < 3000 then 15000 else 20000 end;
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
      'pricing_mode', 'auto_distance', 'distance_m', v_dist));
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
    values (null, 'auto_price_store_order', 'order', p_order_id::text, 'تسعير تلقائي حسب المسافة',
      jsonb_build_object('delivery_fee_minor', 0, 'status', 'requested'),
      jsonb_build_object('delivery_fee_minor', v_fee, 'distance_m', v_dist));

  select count(*) into v_count
  from public.driver_profiles dp join public.user_roles ur on ur.user_id = dp.user_id and ur.role = 'driver'
  where dp.review_status = 'approved' and dp.is_online;
  if v_count = 0 then
    -- priced, but nobody is online to receive it: the administrators dispatch it when a driver shows up (the usual button)
    insert into public.order_events(order_id, actor_id, event_type, details)
      values (p_order_id, v_order.customer_id, 'store_order_attention', jsonb_build_object('reason', 'no_drivers', 'distance_m', v_dist, 'delivery_fee_minor', v_fee))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, p_order_id, v_event, 'store_order_attention', 'طلب مسعّر بدون سائق متاح',
        'طلب #' || left(p_order_id::text, 6) || ' من ' || v_store.name || ' تسعّر تلقائياً (' || to_char(v_fee, 'FM999,999') || ' ل.س، ' || v_km || ' كم) بس ما في سائق متاح هلأ. أرسله لما يتوفر سائق.'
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
revoke all on function private.auto_price_store_order(uuid) from public, anon, authenticated;

-- The notification trigger would send the customer and the driver a vague "تحديث على الطلب" for the new event type;
-- only the administrators are told, by the notifications inserted above.
drop trigger if exists order_event_notification on public.order_events;
create trigger order_event_notification after insert on public.order_events
  for each row when (new.event_type not in (
    'no_driver_response', 'customer_wait_notice',
    'order_delay_driver_shopping', 'order_delay_admin_shopping',
    'order_delay_driver_delivery', 'order_delay_admin_delivery',
    'store_unanswered', 'store_order_attention'
  ))
  execute function private.notify_order_event();

-- Same checks and result as before; the only addition is the last line.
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
  update public.orders set store_id = p_store_id, store_status = 'new' where id = v_id and store_id is null;
  perform private.auto_price_store_order(v_id);
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- 5. the owner pins the shop (once)
create or replace function public.store_set_location(p_store_id uuid, p_latitude double precision, p_longitude double precision)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_store_owner(p_store_id) then raise exception 'Store not found'; end if;
  if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'Invalid location';
  end if;
  update public.stores set latitude = p_latitude, longitude = p_longitude where id = p_store_id;
  if not found then raise exception 'Store not found'; end if;
end;
$$;
revoke all on function public.store_set_location(uuid, double precision, double precision) from public, anon;
grant execute on function public.store_set_location(uuid, double precision, double precision) to authenticated;

-- ---------------------------------------------------------------- 6. live driver location
-- One row per driver (a phone has one position, whatever orders the driver is carrying), overwritten on every report.
-- No direct table access: the driver writes through driver_report_location and a customer reads through
-- order_driver_location, which answers only for that customer's own order, only while it is active and only for the
-- driver carrying it. When the driver has no active order left, the row is wiped.
create table if not exists public.driver_locations (
  driver_id uuid primary key references auth.users(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  updated_at timestamptz not null default now()
);
alter table public.driver_locations enable row level security;
revoke all on public.driver_locations from public, anon, authenticated;

create or replace function public.driver_report_location(p_order_id uuid, p_latitude double precision, p_longitude double precision)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_status text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'Invalid location';
  end if;
  select status into v_status from public.orders where id = p_order_id and driver_id = auth.uid();
  if v_status is null or v_status not in ('accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering') then
    return false;
  end if;
  insert into public.driver_locations(driver_id, order_id, latitude, longitude, updated_at)
    values (auth.uid(), p_order_id, p_latitude, p_longitude, now())
    on conflict (driver_id) do update set order_id = excluded.order_id, latitude = excluded.latitude,
      longitude = excluded.longitude, updated_at = excluded.updated_at;
  return true;
end;
$$;
revoke all on function public.driver_report_location(uuid, double precision, double precision) from public, anon;
grant execute on function public.driver_report_location(uuid, double precision, double precision) to authenticated;

create or replace function public.order_driver_location(p_order_id uuid)
returns table(latitude double precision, longitude double precision, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select dl.latitude, dl.longitude, dl.updated_at
  from public.orders o
  join public.driver_locations dl on dl.driver_id = o.driver_id
  where o.id = p_order_id and o.customer_id = auth.uid()
    and o.status in ('accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering')
    and dl.updated_at > now() - interval '10 minutes'
$$;
revoke all on function public.order_driver_location(uuid) from public, anon;
grant execute on function public.order_driver_location(uuid) to authenticated;

-- A finished or cancelled order leaves no location behind.
create or replace function private.clear_driver_location_when_order_ends()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.driver_id is not null and not exists (
    select 1 from public.orders o
    where o.driver_id = new.driver_id and o.id <> new.id
      and o.status in ('accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering')
  ) then
    delete from public.driver_locations where driver_id = new.driver_id;
  end if;
  return new;
end;
$$;
revoke all on function private.clear_driver_location_when_order_ends() from public, anon, authenticated;
drop trigger if exists orders_clear_driver_location on public.orders;
create trigger orders_clear_driver_location after update of status on public.orders
  for each row when (new.status not in ('accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering')
                     and old.status in ('accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering'))
  execute function private.clear_driver_location_when_order_ends();
