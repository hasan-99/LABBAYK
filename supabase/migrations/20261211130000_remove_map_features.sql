-- Removes everything the map / automatic-distance-pricing work added to the database, and puts back the two
-- pieces of earlier behaviour it had replaced (create_store_order and the order-event notification trigger).
-- Safe to run whether or not the three map migrations (20261211100000, 20261211110000, 20261211120000) were ever
-- applied: every statement is "if exists", and running it twice does nothing the second time.
--
-- After this: orders from partner stores are priced and sent to drivers by an administrator, as before the maps.
-- Dropped for good: the shop pins, the pins saved on orders, the distances and the drivers' live locations.
-- (Customers' saved address pins, addresses.latitude/longitude, were not added by the map work and are left alone.)

begin;

-- ---------------------------------------------------------------- stop the background job
do $$
begin
  perform cron.unschedule('price-pending-store-orders');
exception when others then
  null; -- pg_cron not installed, or the job was never created
end;
$$;

-- ---------------------------------------------------------------- triggers
drop trigger if exists addresses_check_pin on public.addresses;
drop trigger if exists orders_snapshot_dropoff on public.orders;
drop trigger if exists orders_clear_driver_location on public.orders;

-- The notification trigger as it was before the maps (without the 'store_order_attention' exclusion).
drop trigger if exists order_event_notification on public.order_events;
create trigger order_event_notification after insert on public.order_events
  for each row when (new.event_type not in (
    'no_driver_response', 'customer_wait_notice',
    'order_delay_driver_shopping', 'order_delay_admin_shopping',
    'order_delay_driver_delivery', 'order_delay_admin_delivery',
    'store_unanswered'
  ))
  execute function private.notify_order_event();

-- ---------------------------------------------------------------- create_store_order as it was before the maps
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
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- functions the maps added
drop function if exists public.price_pending_store_orders();
drop function if exists private.price_pending_store_orders();
drop function if exists public.service_price_store_order(uuid, integer, text);
drop function if exists private.price_store_order_by_distance(uuid, integer, text);
drop function if exists private.auto_price_store_order(uuid);
drop function if exists public.store_set_location(uuid, double precision, double precision);
drop function if exists public.driver_report_location(uuid, double precision, double precision);
drop function if exists public.order_driver_location(uuid);
drop function if exists private.clear_driver_location_when_order_ends();
drop function if exists private.snapshot_order_dropoff();
drop function if exists private.check_address_pin();
drop function if exists private.in_service_area(double precision, double precision);
drop function if exists private.haversine_m(double precision, double precision, double precision, double precision);

-- ---------------------------------------------------------------- tables and columns
drop table if exists public.driver_locations;

alter table public.orders
  drop column if exists pickup_latitude,
  drop column if exists pickup_longitude,
  drop column if exists dropoff_latitude,
  drop column if exists dropoff_longitude,
  drop column if exists delivery_distance_m,
  drop column if exists delivery_pricing_mode,
  drop column if exists delivery_distance_source;

alter table public.stores drop constraint if exists stores_location_check;
alter table public.stores
  drop column if exists latitude,
  drop column if exists longitude;

commit;
