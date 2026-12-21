-- The app owner manages the team from the phone: lists the admins, adds one from the existing accounts,
-- removes one (the account goes back to an ordinary customer), and removes a driver the same way.
-- Only the owner's own account may call these; the server decides who the owner is (hash of the sign-in
-- email), never the client. Nobody is notified by any of these. Needs 20261221150000 (admin_duty).

create or replace function private.is_app_owner(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    join public.user_roles r on r.user_id = u.id and r.role = 'super_admin'::public.app_role
    where u.id = p_user_id
      and encode(sha256(convert_to(lower(u.email), 'UTF8')), 'hex')
        = 'dc9b882ed867e2daba9ea82eeb06a492f0839d183baf8d85aae32842aa0db399'
  )
$$;
revoke all on function private.is_app_owner(uuid) from public, anon, authenticated;

create function public.is_app_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_app_owner((select auth.uid()))
$$;

-- [{user_id, name, phone, email, available, owner, since}], the owner first.
create function private.admin_team() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', u.id,
           'name', nullif(btrim(coalesce(p.display_name, '')), ''),
           'phone', coalesce(u.phone, ''),
           'email', coalesce(u.email, ''),
           'available', private.admin_available(u.id),
           'owner', private.is_app_owner(u.id),
           'since', r.created_at)
         order by private.is_app_owner(u.id) desc, r.created_at, u.id), '[]'::jsonb)
  from public.user_roles r
  join auth.users u on u.id = r.user_id
  left join public.profiles p on p.id = u.id
  where r.role = 'super_admin'::public.app_role
$$;
revoke all on function private.admin_team() from public, anon, authenticated;

create function public.owner_list_admins() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_app_owner((select auth.uid())) then
    raise insufficient_privilege using message = 'Owner access required';
  end if;
  return private.admin_team();
end
$$;

-- Accounts that match the text and are not admins yet, at most 8: {people: [{user_id, name, phone, email, kind}], more}.
-- kind: 'driver' = an approved driver, 'shop' = a shop owner, null = an ordinary customer (the only kind that can be added).
create function public.owner_find_accounts(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_query text := lower(btrim(translate(coalesce(p_query, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')));
  v_digits text;
  v_people jsonb;
  v_total integer;
begin
  if not private.is_app_owner((select auth.uid())) then
    raise insufficient_privilege using message = 'Owner access required';
  end if;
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
           case when exists (select 1 from public.driver_profiles d where d.user_id = u.id and d.review_status = 'approved') then 'driver'
                when exists (select 1 from public.store_managers m where m.user_id = u.id) then 'shop'
           end as kind
    from auth.users u
    left join public.profiles p on p.id = u.id
    where u.deleted_at is null
      and not exists (select 1 from public.user_roles r
                      where r.user_id = u.id and r.role = 'super_admin'::public.app_role)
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
                            'user_id', l.id, 'name', l.name, 'phone', l.phone, 'email', l.email, 'kind', l.kind)
                            order by (l.name = ''), lower(l.name), l.id) from listed l), '[]'::jsonb),
         (select count(*) from matched)
    into v_people, v_total;
  return jsonb_build_object('people', v_people, 'more', v_total > 8);
end
$$;

-- Makes an ordinary customer account an admin. Returns the admins.
create function public.owner_add_admin(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app_owner((select auth.uid())) then
    raise insufficient_privilege using message = 'Owner access required';
  end if;
  if p_user_id is null or not exists (select 1 from auth.users u where u.id = p_user_id and u.deleted_at is null) then
    raise exception 'Account not found';
  end if;
  if exists (select 1 from public.user_roles r where r.user_id = p_user_id and r.role = 'super_admin'::public.app_role) then
    raise exception 'Account is already an admin';
  end if;
  if exists (select 1 from public.driver_profiles d where d.user_id = p_user_id and d.review_status = 'approved') then
    raise exception 'Account is a driver';
  end if;
  if exists (select 1 from public.store_managers m where m.user_id = p_user_id) then
    raise exception 'Account is a shop owner';
  end if;
  insert into public.user_roles(user_id, role) values (p_user_id, 'super_admin'::public.app_role);
  delete from public.admin_duty where user_id = p_user_id;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason)
    values ((select auth.uid()), 'owner_add_admin', 'user', p_user_id::text, 'Owner added an admin');
  return private.admin_team();
end
$$;

-- Takes the admin role away: the account opens as an ordinary customer from then on. Returns the admins.
create function public.owner_remove_admin(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app_owner((select auth.uid())) then
    raise insufficient_privilege using message = 'Owner access required';
  end if;
  if p_user_id is null or not exists (select 1 from public.user_roles r where r.user_id = p_user_id and r.role = 'super_admin'::public.app_role) then
    raise exception 'Admin not found';
  end if;
  if private.is_app_owner(p_user_id) then
    raise exception 'Owner cannot be removed';
  end if;
  delete from public.user_roles where user_id = p_user_id and role = 'super_admin'::public.app_role;
  delete from public.admin_duty where user_id = p_user_id;
  insert into public.user_roles(user_id, role) values (p_user_id, 'customer'::public.app_role) on conflict do nothing;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason)
    values ((select auth.uid()), 'owner_remove_admin', 'user', p_user_id::text, 'Owner removed an admin');
  return private.admin_team();
end
$$;

-- Takes a driver off the team: the account opens as an ordinary customer from then on. Refused while the
-- driver still has an order in hand (transfer it first). Past orders and money records stay as they are.
create function public.owner_remove_driver(p_user_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app_owner((select auth.uid())) then
    raise insufficient_privilege using message = 'Owner access required';
  end if;
  perform 1 from public.driver_profiles d
    where d.user_id = p_user_id and d.review_status in ('approved', 'suspended') for update;
  if not found then
    raise exception 'Driver not found';
  end if;
  if exists (select 1 from public.orders o where o.driver_id = p_user_id
             and o.status in ('accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering')) then
    raise exception 'Driver has active orders';
  end if;
  update public.order_offers set status = 'revoked', responded_at = now() where driver_id = p_user_id and status = 'pending';
  update public.driver_profiles
    set review_status = 'rejected', is_online = false, approved_at = null, approved_by = null
    where user_id = p_user_id;
  delete from public.user_roles where user_id = p_user_id and role in ('driver'::public.app_role, 'driver_pending'::public.app_role);
  insert into public.user_roles(user_id, role) values (p_user_id, 'customer'::public.app_role) on conflict do nothing;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason)
    values ((select auth.uid()), 'owner_remove_driver', 'user', p_user_id::text, 'Owner removed a driver');
  return true;
end
$$;

revoke all on function public.is_app_owner(), public.owner_list_admins(), public.owner_find_accounts(text),
  public.owner_add_admin(uuid), public.owner_remove_admin(uuid), public.owner_remove_driver(uuid) from public, anon;
grant execute on function public.is_app_owner(), public.owner_list_admins(), public.owner_find_accounts(text),
  public.owner_add_admin(uuid), public.owner_remove_admin(uuid), public.owner_remove_driver(uuid) to authenticated;

notify pgrst, 'reload schema';
