-- A customer can keep several delivery addresses (up to 5) and pick one per order.
-- Until now the app kept one address, and an old copy stayed behind whenever an address that orders
-- point at was edited. Those old copies are marked here so they never show up as addresses again.

alter table public.addresses add column if not exists archived_at timestamptz;

-- Each customer's current address (the default one, else the newest) stays; older copies are archived.
update public.addresses a
   set archived_at = now(), is_default = false
 where a.archived_at is null
   and a.id <> (
     select b.id from public.addresses b
      where b.user_id = a.user_id and b.archived_at is null
      order by b.is_default desc, b.updated_at desc, b.id
      limit 1);

-- The address that stayed is the default one.
update public.addresses a
   set is_default = true
 where a.archived_at is null and not a.is_default
   and not exists (select 1 from public.addresses d where d.user_id = a.user_id and d.is_default);

create index if not exists addresses_live_idx on public.addresses (user_id, updated_at desc) where archived_at is null;

-- Same name and arguments as before, so app versions already installed keep working.
create or replace function public.save_customer_address(
  p_address_id uuid,
  p_label text,
  p_city text,
  p_neighborhood text,
  p_landmark text,
  p_contact_phone text,
  p_governorate text default 'ريف دمشق'
) returns public.addresses
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_old public.addresses%rowtype;
  v_new public.addresses%rowtype;
  v_used boolean;
  v_live integer;
  v_default boolean;
  v_landmark text := nullif(btrim(coalesce(p_landmark, '')), '');
begin
  if v_user is null then raise exception 'Authentication required'; end if;

  if p_address_id is null then
    -- one at a time per customer, so two quick taps cannot go past the limit
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('customer-addresses:' || v_user::text, 0));
    select count(*) into v_live from public.addresses where user_id = v_user and archived_at is null;
    if v_live >= 5 then raise exception 'Too many addresses'; end if;
    select not exists(select 1 from public.addresses where user_id = v_user and is_default) into v_default;
    insert into public.addresses (user_id, zone_id, label, governorate, city, neighborhood, landmark, contact_phone, is_default)
    values (v_user, null, btrim(p_label), btrim(p_governorate), btrim(p_city), btrim(p_neighborhood), v_landmark, btrim(p_contact_phone), v_default)
    returning * into v_new;
    return v_new;
  end if;

  select * into v_old from public.addresses where id = p_address_id and user_id = v_user and archived_at is null for update;
  if not found and exists(select 1 from public.addresses where id = p_address_id and user_id = v_user) then
    -- An app version from before this change can still hold an old copy: it means the customer's current address.
    select * into v_old from public.addresses where user_id = v_user and archived_at is null
     order by is_default desc, updated_at desc, id limit 1 for update;
  end if;
  if v_old.id is null then raise exception 'Address not found'; end if;

  select exists(select 1 from public.orders where address_id = v_old.id) into v_used;
  if v_used then
    -- Orders keep pointing at the old row; the edited copy takes its place.
    update public.addresses set archived_at = now(), is_default = false where id = v_old.id;
    select v_old.is_default or not exists(select 1 from public.addresses where user_id = v_user and is_default) into v_default;
    insert into public.addresses (user_id, zone_id, label, governorate, city, neighborhood, street, landmark, building, floor, contact_phone, is_default)
    values (v_user, null, btrim(p_label), btrim(p_governorate), btrim(p_city), btrim(p_neighborhood), v_old.street, v_landmark, v_old.building, v_old.floor, btrim(p_contact_phone), v_default)
    returning * into v_new;
  else
    update public.addresses
      set label = btrim(p_label), governorate = btrim(p_governorate), city = btrim(p_city),
          neighborhood = btrim(p_neighborhood), landmark = v_landmark, contact_phone = btrim(p_contact_phone)
      where id = v_old.id
      returning * into v_new;
  end if;
  return v_new;
end;
$$;

revoke all on function public.save_customer_address(uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.save_customer_address(uuid, text, text, text, text, text, text) to authenticated;

-- Removes one of the customer's addresses. The last one cannot be removed. An address that orders point
-- at is kept for them (archived); one that was never used is deleted.
create or replace function public.delete_customer_address(p_address_id uuid)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_old public.addresses%rowtype;
  v_next uuid;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('customer-addresses:' || v_user::text, 0));
  select * into v_old from public.addresses where id = p_address_id and user_id = v_user and archived_at is null for update;
  if not found then raise exception 'Address not found'; end if;
  select id into v_next from public.addresses
   where user_id = v_user and archived_at is null and id <> v_old.id
   order by is_default desc, updated_at desc, id limit 1;
  if v_next is null then raise exception 'Last address'; end if;

  if exists(select 1 from public.orders where address_id = v_old.id) then
    update public.addresses set archived_at = now(), is_default = false where id = v_old.id;
  else
    delete from public.addresses where id = v_old.id;
  end if;
  if v_old.is_default then update public.addresses set is_default = true where id = v_next; end if;
  return v_next;
end;
$$;

revoke all on function public.delete_customer_address(uuid) from public, anon;
grant execute on function public.delete_customer_address(uuid) to authenticated;
