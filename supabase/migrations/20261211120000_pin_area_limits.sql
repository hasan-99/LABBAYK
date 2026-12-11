-- A pin (customer's home or a shop) must lie inside the delivery area: Damascus and Rif Dimashq.
-- The apps refuse it first; this keeps the database honest for any other caller.
-- The box is the same as SERVICE_AREA in apps/mobile/src/lib/geo.ts.
-- This file is a proposal to apply by hand; it has not been run against any live Supabase project.

create or replace function private.in_service_area(p_latitude double precision, p_longitude double precision)
returns boolean language sql immutable parallel safe set search_path = '' as $$
  select p_latitude between 32.9 and 34.2 and p_longitude between 35.7 and 37.4
$$;
revoke all on function private.in_service_area(double precision, double precision) from public, anon;
grant execute on function private.in_service_area(double precision, double precision) to authenticated;

-- Customer addresses: only a NEW or CHANGED pin is checked, so nothing already saved is ever blocked.
create or replace function private.check_address_pin()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.latitude is not null and new.longitude is not null
     and (tg_op = 'INSERT' or new.latitude is distinct from old.latitude or new.longitude is distinct from old.longitude)
     and not private.in_service_area(new.latitude, new.longitude) then
    raise exception 'Pin is outside the delivery area';
  end if;
  return new;
end;
$$;
drop trigger if exists addresses_check_pin on public.addresses;
create trigger addresses_check_pin before insert or update of latitude, longitude on public.addresses
  for each row execute function private.check_address_pin();

-- Shop pin set by its owner.
create or replace function public.store_set_location(p_store_id uuid, p_latitude double precision, p_longitude double precision)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_store_owner(p_store_id) then raise exception 'Store not found'; end if;
  if p_latitude is null or p_longitude is null or p_latitude not between -90 and 90 or p_longitude not between -180 and 180 then
    raise exception 'Invalid location';
  end if;
  if not private.in_service_area(p_latitude, p_longitude) then raise exception 'Pin is outside the delivery area'; end if;
  update public.stores set latitude = p_latitude, longitude = p_longitude where id = p_store_id;
  if not found then raise exception 'Store not found'; end if;
end;
$$;
revoke all on function public.store_set_location(uuid, double precision, double precision) from public, anon;
grant execute on function public.store_set_location(uuid, double precision, double precision) to authenticated;
