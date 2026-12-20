-- Linking a shop owner by searching for the account (name, mobile number or email) instead of typing
-- the exact number. Linking by number (admin_add_store_manager / admin_set_store_manager) stays as it is.

-- Accounts that match the text, at most 8: {people: [{user_id, name, phone, email, linked}], more}.
-- linked: 'here' = already an owner of this shop, 'other' = owner of another shop, null = free.
-- Administrators and approved drivers are left out: the shop page lives in the customer account screen.
create or replace function public.admin_find_store_owner_accounts(p_store_id uuid, p_query text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_query text := lower(btrim(translate(coalesce(p_query, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')));
  v_digits text;
  v_people jsonb;
  v_total integer;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if char_length(v_query) < 2 then return jsonb_build_object('people', '[]'::jsonb, 'more', false); end if;
  if char_length(v_query) > 80 then v_query := left(v_query, 80); end if;

  v_digits := regexp_replace(v_query, '[^0-9]', '', 'g');
  if v_query ~ '^[0-9+ ()-]+$' then
    v_digits := regexp_replace(v_digits, '^(00963|963|0)', '');
  else
    v_digits := '';
  end if;

  with matched as (
    select u.id, btrim(coalesce(p.display_name, '')) as name,
           coalesce(u.phone, '') as phone, coalesce(u.email, '') as email,
           (select m.store_id from public.store_managers m where m.user_id = u.id limit 1) as store_id
    from auth.users u
    left join public.profiles p on p.id = u.id
    where not exists (select 1 from public.user_roles r
                      where r.user_id = u.id and r.role = 'super_admin'::public.app_role)
      and not exists (select 1 from public.driver_profiles d
                      where d.user_id = u.id and d.review_status = 'approved')
      and (
        position(v_query in lower(coalesce(p.display_name, ''))) > 0
        or position(v_query in lower(coalesce(u.email, ''))) > 0
        or (char_length(v_digits) >= 2
            and position(v_digits in regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g')) > 0)
      )
  ), listed as (
    select * from matched order by (name = ''), lower(name), id limit 8
  )
  select coalesce((select jsonb_agg(jsonb_build_object(
                            'user_id', l.id, 'name', l.name, 'phone', l.phone, 'email', l.email,
                            'linked', case when l.store_id is null then null
                                           when l.store_id = p_store_id then 'here' else 'other' end)
                            order by (l.name = ''), lower(l.name), l.id) from listed l), '[]'::jsonb),
         (select count(*) from matched)
    into v_people, v_total;
  return jsonb_build_object('people', v_people, 'more', v_total > 8);
end;
$$;
revoke all on function public.admin_find_store_owner_accounts(uuid, text) from public, anon;
grant execute on function public.admin_find_store_owner_accounts(uuid, text) to authenticated;

-- Links the chosen account as an owner of the shop. Same rules as linking by number.
-- Returns the shop's owners: [{user_id, name, phone}].
create or replace function public.admin_add_store_manager_account(p_store_id uuid, p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'Store not found'; end if;
  if p_user_id is null or not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'Account not found';
  end if;
  if exists (select 1 from public.user_roles r where r.user_id = p_user_id and r.role = 'super_admin'::public.app_role)
     or exists (select 1 from public.driver_profiles d where d.user_id = p_user_id and d.review_status = 'approved') then
    raise exception 'Account is not a customer account';
  end if;
  select m.store_id into v_store from public.store_managers m where m.user_id = p_user_id;
  if v_store = p_store_id then raise exception 'Account already manages this store'; end if;
  if v_store is not null then raise exception 'Account already manages another store'; end if;
  begin
    insert into public.store_managers(store_id, user_id, created_by) values (p_store_id, p_user_id, auth.uid());
  exception when unique_violation then
    -- a database that still allows one owner per shop
    raise exception 'Store already has an owner';
  end;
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
revoke all on function public.admin_add_store_manager_account(uuid, uuid) from public, anon;
grant execute on function public.admin_add_store_manager_account(uuid, uuid) to authenticated;
