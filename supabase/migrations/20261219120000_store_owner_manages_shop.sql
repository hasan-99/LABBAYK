-- The shop owner is back, for the shop's catalogue only.
--   * An administrator links an account that is already registered with a mobile number to one shop
--     (one owner per shop, one shop per owner) and can unlink it.
--   * The owner stays an ordinary customer account. In addition it may, for its own shop only:
--     add items, edit an item's name / category / unit / price / photo, hide and show items,
--     and edit the shop's opening hours, address and phone number.
--   * Administrators keep everything else: showing or hiding the shop, its name and kind, logo and cover,
--     offer prices, and deleting items.
--   * The order flow is not touched: the owner sees no orders and gets no order notifications.
-- A new table is used (the old store_owners rows stay as they are and give no access).
-- Safe to run more than once.

begin;

-- ---------------------------------------------------------------- 1. who manages which shop
create table if not exists public.store_managers (
  store_id uuid primary key references public.stores(id) on delete cascade,
  user_id uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);
alter table public.store_managers enable row level security;
-- No policies: the table is reached through the functions below only.
revoke all on public.store_managers from public, anon, authenticated;

-- The shop the signed-in account manages, or null.
create or replace function private.managed_store_id()
returns uuid language sql stable security definer set search_path = '' as $$
  select store_id from public.store_managers where user_id = (select auth.uid())
$$;
revoke all on function private.managed_store_id() from public, anon;
grant execute on function private.managed_store_id() to authenticated;

-- ---------------------------------------------------------------- 2. the administrator links and unlinks
-- The owner linked to a shop: {user_id, name, phone} or null.
create or replace function public.admin_store_manager(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  return (
    select jsonb_build_object(
      'user_id', m.user_id,
      'name', nullif(btrim(coalesce(p.display_name, '')), ''),
      'phone', u.phone)
    from public.store_managers m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.id = m.user_id
    where m.store_id = p_store_id
  );
end;
$$;
revoke all on function public.admin_store_manager(uuid) from public, anon;
grant execute on function public.admin_store_manager(uuid) to authenticated;

-- Links the account registered with this mobile number to the shop (replacing the shop's previous owner).
create or replace function public.admin_set_store_manager(p_store_id uuid, p_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_national text := substring(regexp_replace(translate(coalesce(p_phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '\D', '', 'g') from '^(?:00963|963|0)?(9[0-9]{8})$');
  v_users uuid[];
  v_user uuid;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'Store not found'; end if;
  if v_national is null then raise exception 'Invalid phone number'; end if;

  select array_agg(u.id) into v_users
  from auth.users u
  where u.phone is not null
    and substring(regexp_replace(u.phone, '\D', '', 'g') from '^(?:00963|963|0)?(9[0-9]{8})$') = v_national;
  if coalesce(array_length(v_users, 1), 0) = 0 then raise exception 'No account with this phone'; end if;
  if array_length(v_users, 1) > 1 then raise exception 'Phone matches more than one account'; end if;
  v_user := v_users[1];

  -- The shop page lives in the customer account screen, which administrators and approved drivers do not have.
  if exists (select 1 from public.user_roles r where r.user_id = v_user and r.role = 'super_admin'::public.app_role)
     or exists (select 1 from public.driver_profiles d where d.user_id = v_user and d.review_status = 'approved') then
    raise exception 'Account is not a customer account';
  end if;
  if exists (select 1 from public.store_managers m where m.user_id = v_user and m.store_id <> p_store_id) then
    raise exception 'Account already manages another store';
  end if;

  insert into public.store_managers(store_id, user_id, created_by)
  values (p_store_id, v_user, auth.uid())
  on conflict (store_id) do update set user_id = excluded.user_id, created_at = now(), created_by = excluded.created_by;

  return public.admin_store_manager(p_store_id);
end;
$$;
revoke all on function public.admin_set_store_manager(uuid, text) from public, anon;
grant execute on function public.admin_set_store_manager(uuid, text) to authenticated;

create or replace function public.admin_clear_store_manager(p_store_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  delete from public.store_managers where store_id = p_store_id;
end;
$$;
revoke all on function public.admin_clear_store_manager(uuid) from public, anon;
grant execute on function public.admin_clear_store_manager(uuid) to authenticated;

-- ---------------------------------------------------------------- 3. the owner reads its shop
-- One call: the shop, its phone and all its items (hidden ones too). Null for an account without a shop.
create or replace function public.my_store()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'store', jsonb_build_object(
      'id', s.id, 'name', s.name, 'kind', s.kind, 'area', s.area,
      'open_hour', s.open_hour, 'close_hour', s.close_hour,
      'icon', s.icon, 'tone', s.tone, 'visible', s.visible,
      'logo_path', to_jsonb(s)->'logo_path', 'cover_path', to_jsonb(s)->'cover_path'),
    'phone', (select c.phone from public.store_contacts c where c.store_id = s.id),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'store_id', i.store_id, 'category', i.category, 'name', i.name, 'unit', i.unit,
        'description', i.description, 'emoji', i.emoji, 'sort_order', i.sort_order,
        'fixed_price_minor', i.fixed_price_minor, 'offer_price_minor', to_jsonb(i)->'offer_price_minor',
        'image_path', i.image_path, 'sold_out_until', i.sold_out_until
      ) order by i.sort_order, i.created_at)
      from public.store_items i where i.store_id = s.id), '[]'::jsonb))
  from public.stores s
  where s.id = (select private.managed_store_id())
$$;
revoke all on function public.my_store() from public, anon;
grant execute on function public.my_store() to authenticated;

-- ---------------------------------------------------------------- 4. the owner edits its items
-- Adds an item (p_item_id null) or edits one. The photo changes only when p_set_image is true.
-- The offer price belongs to the administrators; it is dropped when it no longer undercuts the new price.
create or replace function public.my_store_save_item(
  p_item_id uuid, p_name text, p_category text, p_unit text, p_price_minor integer,
  p_image_path text default null, p_set_image boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := private.managed_store_id();
  v_kind text;
  v_name text := btrim(coalesce(p_name, ''));
  v_category text := btrim(coalesce(p_category, ''));
  v_unit text := btrim(coalesce(p_unit, ''));
  v_id uuid;
begin
  if v_store is null then raise exception 'No store to manage'; end if;
  if char_length(v_name) not between 1 and 60 then raise exception 'Invalid item name'; end if;
  if char_length(v_category) not between 1 and 40 then raise exception 'Invalid item category'; end if;
  if char_length(v_unit) not between 1 and 20 then raise exception 'Invalid item unit'; end if;
  if p_price_minor is not null and p_price_minor not between 1 and 1000000000 then raise exception 'Invalid item price'; end if;
  select kind into v_kind from public.stores where id = v_store;
  if p_price_minor is null and v_kind in ('restaurant', 'asroniyeh', 'juice') then raise exception 'Item price is required'; end if;
  if p_set_image and p_image_path is not null
     and (char_length(p_image_path) > 180 or strpos(p_image_path, '..') > 0 or left(p_image_path, 37) <> v_store::text || '/') then
    raise exception 'Invalid item photo';
  end if;

  if p_item_id is null then
    insert into public.store_items(store_id, category, name, unit, emoji, sort_order, fixed_price_minor, image_path)
    values (v_store, v_category, v_name, v_unit, E'\U0001F6D2',
      coalesce((select max(sort_order) + 1 from public.store_items where store_id = v_store), 0),
      p_price_minor, case when p_set_image then p_image_path end)
    returning id into v_id;
  else
    update public.store_items
    set category = v_category, name = v_name, unit = v_unit, fixed_price_minor = p_price_minor,
        image_path = case when p_set_image then p_image_path else image_path end
    where id = p_item_id and store_id = v_store
    returning id into v_id;
    if v_id is null then raise exception 'Item not found'; end if;
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'store_items' and column_name = 'offer_price_minor') then
      execute 'update public.store_items set offer_price_minor = null
               where id = $1 and offer_price_minor is not null and (fixed_price_minor is null or offer_price_minor >= fixed_price_minor)'
        using v_id;
    end if;
  end if;
  return v_id;
end;
$$;
revoke all on function public.my_store_save_item(uuid, text, text, text, integer, text, boolean) from public, anon;
grant execute on function public.my_store_save_item(uuid, text, text, text, integer, text, boolean) to authenticated;

-- Hides an item from customers (the same switch the administrators use) or shows it again.
create or replace function public.my_store_set_item_hidden(p_item_id uuid, p_hidden boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid := private.managed_store_id();
begin
  if v_store is null then raise exception 'No store to manage'; end if;
  update public.store_items
  set sold_out_until = case when coalesce(p_hidden, false) then now() + interval '100 years' end
  where id = p_item_id and store_id = v_store;
  if not found then raise exception 'Item not found'; end if;
end;
$$;
revoke all on function public.my_store_set_item_hidden(uuid, boolean) from public, anon;
grant execute on function public.my_store_set_item_hidden(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- 5. the owner edits hours, address and phone
create or replace function public.my_store_update_info(p_open_hour integer, p_close_hour integer, p_area text, p_phone text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := private.managed_store_id();
  v_area text := btrim(coalesce(p_area, ''));
  v_phone text := regexp_replace(translate(btrim(coalesce(p_phone, '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[\s\-()]', '', 'g');
begin
  if v_store is null then raise exception 'No store to manage'; end if;
  if p_open_hour is null or p_close_hour is null or p_open_hour not between 0 and 23 or p_close_hour not between 0 and 23 then
    raise exception 'Invalid store hours';
  end if;
  if char_length(v_area) not between 1 and 80 then raise exception 'Invalid store address'; end if;
  if v_phone <> '' and v_phone !~ '^\+?[0-9]{7,15}$' then raise exception 'Invalid phone number'; end if;

  update public.stores set open_hour = p_open_hour, close_hour = p_close_hour, area = v_area where id = v_store;
  if v_phone = '' then
    delete from public.store_contacts where store_id = v_store;
  else
    insert into public.store_contacts(store_id, phone, updated_at) values (v_store, v_phone, now())
    on conflict (store_id) do update set phone = excluded.phone, updated_at = excluded.updated_at;
  end if;
end;
$$;
revoke all on function public.my_store_update_info(integer, integer, text, text) from public, anon;
grant execute on function public.my_store_update_info(integer, integer, text, text) to authenticated;

-- ---------------------------------------------------------------- 6. item photos: the owner's own folder
drop policy if exists store_item_images_manager_insert on storage.objects;
drop policy if exists store_item_images_manager_select on storage.objects;
drop policy if exists store_item_images_manager_delete on storage.objects;
create policy store_item_images_manager_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'store-item-images' and split_part(name, '/', 1) = (select private.managed_store_id())::text);
create policy store_item_images_manager_select on storage.objects for select to authenticated
  using (bucket_id = 'store-item-images' and split_part(name, '/', 1) = (select private.managed_store_id())::text);
create policy store_item_images_manager_delete on storage.objects for delete to authenticated
  using (bucket_id = 'store-item-images' and split_part(name, '/', 1) = (select private.managed_store_id())::text);

notify pgrst, 'reload schema';

commit;
