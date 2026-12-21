-- Permissions the app owner gives each admin. Without any, an admin does the daily order work, sees the
-- drivers, the shops and the delivery hours, hides a shop or an item, blocks a customer, and reads the
-- feedback and the reports. Each of the rest needs its permission:
--   drivers  : accept or reject a driver application, create or cancel an invite link
--   stores   : add, edit or delete a shop, an item, a shop offer, a shop phone, a shop owner link
--   announce : send «إشعار للزباين»
--   offers   : change the welcome offer, give a delivery gift
--   hours    : change the delivery hours
--   money    : see the money page and record a payment to a driver
-- The checks sit on the tables themselves (triggers), so every path is covered: a direct write, today's
-- functions and tomorrow's. They only ever limit an admin who is not the owner. Customers, drivers, shop
-- owners and the server's own jobs pass as before, and so does everyone when no owner account exists.
-- Needs 20261221150000 and 20261221160000.

create table public.admin_permissions (
  user_id uuid not null references auth.users(id) on delete cascade,
  permission text not null check (permission in ('drivers', 'stores', 'announce', 'offers', 'hours', 'money')),
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, permission)
);
alter table public.admin_permissions enable row level security;
revoke all on public.admin_permissions from public, anon, authenticated;

create function private.admin_can(p_permission text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then return true; end if;
  if not exists (select 1 from public.user_roles r where r.user_id = v_user and r.role = 'super_admin'::public.app_role) then
    return true;
  end if;
  if private.is_app_owner(v_user) then return true; end if;
  if not exists (select 1 from public.user_roles r where r.role = 'super_admin'::public.app_role and private.is_app_owner(r.user_id)) then
    return true;
  end if;
  return exists (select 1 from public.admin_permissions p where p.user_id = v_user and p.permission = p_permission);
end
$$;
revoke all on function private.admin_can(text) from public, anon, authenticated;

-- Any write to the table needs the permission named in the trigger.
create function private.require_admin_permission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not private.admin_can(tg_argv[0]) then
    raise insufficient_privilege using message = 'Admin permission required: ' || tg_argv[0];
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end
$$;
revoke all on function private.require_admin_permission() from public, anon, authenticated;

-- An update needs the permission unless it only touches the columns named after it (hiding, pausing).
create function private.require_admin_permission_except() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_free text[] := tg_argv[1:] || array['updated_at'];
begin
  if (to_jsonb(new) - v_free) is distinct from (to_jsonb(old) - v_free) and not private.admin_can(tg_argv[0]) then
    raise insufficient_privilege using message = 'Admin permission required: ' || tg_argv[0];
  end if;
  return new;
end
$$;
revoke all on function private.require_admin_permission_except() from public, anon, authenticated;

-- A table that is not there yet (its migration was never applied) is skipped, not an error.
do $$
declare
  v_rule record;
begin
  for v_rule in select * from (values
    -- Drivers: the application decision and the invite links.
    ('public.driver_profiles', 'admin_permission_review', 'before update of review_status', 'when (old.review_status is distinct from new.review_status)', 'private.require_admin_permission(''drivers'')'),
    ('public.driver_invites', 'admin_permission_write', 'before insert or update or delete', '', 'private.require_admin_permission(''drivers'')'),
    -- Shops: everything but showing/hiding and pausing a shop, and marking an item available or not.
    ('public.stores', 'admin_permission_write', 'before insert or delete', '', 'private.require_admin_permission(''stores'')'),
    ('public.stores', 'admin_permission_edit', 'before update', '', 'private.require_admin_permission_except(''stores'', ''visible'', ''paused_until'')'),
    ('public.store_items', 'admin_permission_write', 'before insert or delete', '', 'private.require_admin_permission(''stores'')'),
    ('public.store_items', 'admin_permission_edit', 'before update', '', 'private.require_admin_permission_except(''stores'', ''sold_out_until'')'),
    ('public.store_offers', 'admin_permission_write', 'before insert or update or delete', '', 'private.require_admin_permission(''stores'')'),
    ('public.store_contacts', 'admin_permission_write', 'before insert or update or delete', '', 'private.require_admin_permission(''stores'')'),
    ('public.store_managers', 'admin_permission_write', 'before insert or update or delete', '', 'private.require_admin_permission(''stores'')'),
    -- «إشعار للزباين»: the announcement is recorded in the same call, so refusing the record refuses the send.
    ('public.announcements', 'admin_permission_write', 'before insert', '', 'private.require_admin_permission(''announce'')'),
    -- Offers: the welcome offer and a delivery gift.
    ('public.app_offers', 'admin_permission_write', 'before insert or update', '', 'private.require_admin_permission(''offers'')'),
    ('private.delivery_gifts', 'admin_permission_write', 'before insert', '', 'private.require_admin_permission(''offers'')'),
    -- Delivery hours.
    ('public.delivery_hours', 'admin_permission_write', 'before insert or update', '', 'private.require_admin_permission(''hours'')'),
    -- Money: a payment to a driver and a manual correction. What an order writes by itself is not touched.
    ('public.driver_wallet_ledger', 'admin_permission_money', 'before insert', 'when (new.entry_type in (''cash_top_up'', ''manual_adjustment''))', 'private.require_admin_permission(''money'')')
  ) as rules(target, name, timing, condition, action)
  loop
    if to_regclass(v_rule.target) is not null then
      execute format('create trigger %I %s on %s for each row %s execute function %s',
                     v_rule.name, v_rule.timing, v_rule.target, v_rule.condition, v_rule.action);
    end if;
  end loop;
end
$$;

-- What the signed-in admin may do: {owner, permissions: [...]}. The owner (and everyone, when there is no
-- owner account) has them all.
create function public.my_admin_access() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_all jsonb := '["drivers", "stores", "announce", "offers", "hours", "money"]'::jsonb;
begin
  if not private.is_admin() then
    raise insufficient_privilege using message = 'Admin access required';
  end if;
  if private.is_app_owner(v_user) then
    return jsonb_build_object('owner', true, 'permissions', v_all);
  end if;
  if not exists (select 1 from public.user_roles r where r.role = 'super_admin'::public.app_role and private.is_app_owner(r.user_id)) then
    return jsonb_build_object('owner', false, 'permissions', v_all);
  end if;
  return jsonb_build_object('owner', false, 'permissions', coalesce(
    (select jsonb_agg(p.permission order by p.permission) from public.admin_permissions p where p.user_id = v_user), '[]'::jsonb));
end
$$;

-- The team with each admin's permissions (the owner's page).
create or replace function private.admin_team() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', u.id,
           'name', nullif(btrim(coalesce(p.display_name, '')), ''),
           'phone', coalesce(u.phone, ''),
           'email', coalesce(u.email, ''),
           'available', private.admin_available(u.id),
           'owner', private.is_app_owner(u.id),
           'since', r.created_at,
           'permissions', coalesce((select jsonb_agg(ap.permission order by ap.permission)
                                    from public.admin_permissions ap where ap.user_id = u.id), '[]'::jsonb))
         order by private.is_app_owner(u.id) desc, r.created_at, u.id), '[]'::jsonb)
  from public.user_roles r
  join auth.users u on u.id = r.user_id
  left join public.profiles p on p.id = u.id
  where r.role = 'super_admin'::public.app_role
$$;

-- Gives or takes one permission. Returns the admins.
create function public.owner_set_admin_permission(p_user_id uuid, p_permission text, p_allowed boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app_owner((select auth.uid())) then
    raise insufficient_privilege using message = 'Owner access required';
  end if;
  if p_permission is null or p_permission not in ('drivers', 'stores', 'announce', 'offers', 'hours', 'money') or p_allowed is null then
    raise exception 'Invalid permission';
  end if;
  if p_user_id is null or not exists (select 1 from public.user_roles r where r.user_id = p_user_id and r.role = 'super_admin'::public.app_role) then
    raise exception 'Admin not found';
  end if;
  if private.is_app_owner(p_user_id) then
    raise exception 'Owner has every permission';
  end if;
  if p_allowed then
    insert into public.admin_permissions(user_id, permission, granted_by) values (p_user_id, p_permission, (select auth.uid()))
    on conflict do nothing;
  else
    delete from public.admin_permissions where user_id = p_user_id and permission = p_permission;
  end if;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason)
    values ((select auth.uid()), case when p_allowed then 'owner_grant_permission' else 'owner_revoke_permission' end,
            'user', p_user_id::text, 'Permission: ' || p_permission);
  return private.admin_team();
end
$$;

-- A removed admin keeps no permissions, and a new admin starts with none.
create function private.clear_admin_permissions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    delete from public.admin_permissions where user_id = old.user_id;
    return old;
  end if;
  delete from public.admin_permissions where user_id = new.user_id;
  return new;
end
$$;
revoke all on function private.clear_admin_permissions() from public, anon, authenticated;
create trigger clear_admin_permissions_added after insert on public.user_roles
  for each row when (new.role = 'super_admin'::public.app_role) execute function private.clear_admin_permissions();
create trigger clear_admin_permissions_removed after delete on public.user_roles
  for each row when (old.role = 'super_admin'::public.app_role) execute function private.clear_admin_permissions();

revoke all on function public.my_admin_access(), public.owner_set_admin_permission(uuid, text, boolean) from public, anon;
grant execute on function public.my_admin_access(), public.owner_set_admin_permission(uuid, text, boolean) to authenticated;

notify pgrst, 'reload schema';
