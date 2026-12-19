-- A shop may have several owner accounts (partners, a brother who also edits the menu). Each account
-- still manages one shop only. The administrator adds owners one by one and unlinks any single one.
-- What an owner may do (private.managed_store_id and the my_store_* functions) does not change.

begin;

-- ---------------------------------------------------------------- 1. one row per owner account
do $$
declare
  v_name text;
begin
  -- The first version allowed one row per shop (primary key on store_id).
  select c.conname into v_name
  from pg_catalog.pg_constraint c
  where c.conrelid = 'public.store_managers'::regclass and c.contype = 'p'
    and c.conkey = array[(select a.attnum from pg_catalog.pg_attribute a
                          where a.attrelid = c.conrelid and a.attname = 'store_id')];
  if v_name is not null then
    execute format('alter table public.store_managers drop constraint %I', v_name);
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint c
                 where c.conrelid = 'public.store_managers'::regclass and c.contype = 'p') then
    alter table public.store_managers add constraint store_managers_pkey primary key (user_id);
  end if;
end;
$$;
create index if not exists store_managers_store_idx on public.store_managers (store_id, created_at);

-- ---------------------------------------------------------------- 2. the account behind a mobile number
-- Returns the one account registered with this number that may be a shop owner, or raises why not.
create or replace function private.store_manager_account(p_phone text)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_national text := substring(regexp_replace(translate(coalesce(p_phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '\D', '', 'g') from '^(?:00963|963|0)?(9[0-9]{8})$');
  v_users uuid[];
  v_user uuid;
begin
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
  return v_user;
end;
$$;
revoke all on function private.store_manager_account(text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 3. the administrator's list
-- Every owner linked to a shop, oldest link first: [{user_id, name, phone}].
create or replace function public.admin_store_managers(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'user_id', m.user_id,
      'name', nullif(btrim(coalesce(p.display_name, '')), ''),
      'phone', u.phone) order by m.created_at, m.user_id)
    from public.store_managers m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.id = m.user_id
    where m.store_id = p_store_id
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_store_managers(uuid) from public, anon;
grant execute on function public.admin_store_managers(uuid) to authenticated;

-- Adds the account registered with this mobile number to the shop's owners; the others stay.
create or replace function public.admin_add_store_manager(p_store_id uuid, p_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_store uuid;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'Store not found'; end if;
  v_user := private.store_manager_account(p_phone);
  select m.store_id into v_store from public.store_managers m where m.user_id = v_user;
  if v_store = p_store_id then raise exception 'Account already manages this store'; end if;
  if v_store is not null then raise exception 'Account already manages another store'; end if;
  insert into public.store_managers(store_id, user_id, created_by) values (p_store_id, v_user, auth.uid());
  return public.admin_store_managers(p_store_id);
end;
$$;
revoke all on function public.admin_add_store_manager(uuid, text) from public, anon;
grant execute on function public.admin_add_store_manager(uuid, text) to authenticated;

-- Unlinks one owner; the shop's other owners stay.
create or replace function public.admin_remove_store_manager(p_store_id uuid, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  delete from public.store_managers where store_id = p_store_id and user_id = p_user_id;
  return public.admin_store_managers(p_store_id);
end;
$$;
revoke all on function public.admin_remove_store_manager(uuid, uuid) from public, anon;
grant execute on function public.admin_remove_store_manager(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- 4. the first version's functions keep working
-- An app that has not updated yet shows one owner: it gets the oldest link.
create or replace function public.admin_store_manager(p_store_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  return public.admin_store_managers(p_store_id) -> 0;
end;
$$;
revoke all on function public.admin_store_manager(uuid) from public, anon;
grant execute on function public.admin_store_manager(uuid) to authenticated;

create or replace function public.admin_set_store_manager(p_store_id uuid, p_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'Store not found'; end if;
  v_user := private.store_manager_account(p_phone);
  if exists (select 1 from public.store_managers m where m.user_id = v_user and m.store_id <> p_store_id) then
    raise exception 'Account already manages another store';
  end if;
  insert into public.store_managers(store_id, user_id, created_by)
  values (p_store_id, v_user, auth.uid())
  on conflict (user_id) do nothing;
  return public.admin_store_manager(p_store_id);
end;
$$;
revoke all on function public.admin_set_store_manager(uuid, text) from public, anon;
grant execute on function public.admin_set_store_manager(uuid, text) to authenticated;

commit;

notify pgrst, 'reload schema';
