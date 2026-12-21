-- The owner's «سجل الأدمنية» page: who did what, and when.
--
-- Most admin actions already land in public.admin_audit_log (pricing, cancelling, moving an order, payments,
-- blocking a customer, permissions…). What was missing is the work admins do by writing straight to tables:
-- shops, items, shop offers, shop phone, shop owners, delivery hours, accepting or refusing a driver,
-- announcements and delivery gifts. Part 1 records those from now on. Part 2 is the read for the page.
-- Nothing here changes what an admin can do, and none of it sends anything to anyone.

-- ---------------------------------------------------------------------------------------------------------
-- 1) Record direct table edits made by an admin.
-- ---------------------------------------------------------------------------------------------------------

create or replace function private.activity_person_name(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select nullif(btrim(coalesce(d.first_name, '') || ' ' || coalesce(d.last_name, '')), '')
       from public.driver_profiles d where d.user_id = p_user_id),
    (select nullif(btrim(coalesce(p.display_name, '')), '') from public.profiles p where p.id = p_user_id))
$$;

create or replace function private.activity_uuid(p_text text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when p_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p_text::uuid end
$$;

-- A failure in here must never stop the admin's own write, so the whole body is guarded.
create or replace function private.log_admin_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_old jsonb;
  v_new jsonb;
  v_row jsonb;
  v_before jsonb := '{}'::jsonb;
  v_after jsonb := '{}'::jsonb;
  v_names jsonb := '{}'::jsonb;
  v_key text;
  v_store uuid;
  v_skip constant text[] := array['updated_at', 'updated_by', 'created_at', 'created_by', 'sort_order', 'owner_accepts_orders'];
begin
  begin
    if v_actor is null or not exists (
      select 1 from public.user_roles r where r.user_id = v_actor and r.role = 'super_admin'::public.app_role
    ) then
      return null;
    end if;

    if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
    if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
    v_row := coalesce(v_new, v_old);

    if tg_op = 'UPDATE' then
      for v_key in select k from jsonb_object_keys(v_new) as k loop
        if v_key <> all (v_skip) and (v_new -> v_key) is distinct from (v_old -> v_key) then
          v_before := v_before || jsonb_build_object(v_key, v_old -> v_key);
          v_after := v_after || jsonb_build_object(v_key, v_new -> v_key);
        end if;
      end loop;
      if v_after = '{}'::jsonb then return null; end if;
    elsif tg_op = 'INSERT' then
      v_after := v_new - v_skip;
    else
      v_before := v_old - v_skip;
    end if;

    if tg_table_name = 'stores' then
      v_names := jsonb_build_object('_label', v_row ->> 'name');
    elsif tg_table_name <> 'delivery_hours' then
      v_store := private.activity_uuid(v_row ->> 'store_id');
      -- Deleting a shop removes its items, offers, phone and owners with it: one line for the shop is enough.
      if tg_op = 'DELETE' and not exists (select 1 from public.stores s where s.id = v_store) then
        return null;
      end if;
      v_names := jsonb_build_object(
        '_store', (select s.name from public.stores s where s.id = v_store),
        '_label', coalesce(v_row ->> 'name', v_row ->> 'reward'));
      if tg_table_name = 'store_managers' then
        v_names := v_names || jsonb_build_object(
          '_user', private.activity_person_name(private.activity_uuid(v_row ->> 'user_id')));
      end if;
    end if;

    insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
    values (v_actor, tg_table_name || '_' || lower(tg_op), tg_table_name,
            coalesce(v_row ->> 'id', v_row ->> 'store_id', '1'), 'تعديل مباشر من الأدمن',
            jsonb_strip_nulls(v_before || v_names), jsonb_strip_nulls(v_after || v_names));
  exception when others then
    null;
  end;
  return null;
end
$$;

create or replace function private.log_admin_driver_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  begin
    if v_actor is not null and v_actor <> new.user_id and exists (
      select 1 from public.user_roles r where r.user_id = v_actor and r.role = 'super_admin'::public.app_role
    ) then
      insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason)
      values (v_actor, case when new.review_status::text = 'approved' then 'driver_accept' else 'driver_reject' end,
              'user', new.user_id::text, 'قرار على طلب سائق');
    end if;
  exception when others then
    null;
  end;
  return null;
end
$$;

create or replace function private.log_admin_announcement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(new);
  v_actor uuid := coalesce(private.activity_uuid(v_row ->> 'sent_by'), (select auth.uid()));
begin
  begin
    if v_actor is not null then
      insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, after_data)
      values (v_actor, 'send_announcement', 'announcement', coalesce(v_row ->> 'id', '1'), 'إشعار للزباين',
              jsonb_strip_nulls(jsonb_build_object(
                'title', v_row ->> 'title', 'recipient_id', v_row ->> 'recipient_id',
                'recipient_label', v_row ->> 'recipient_label', 'recipients', v_row -> 'recipients')));
    end if;
  exception when others then
    null;
  end;
  return null;
end
$$;

create or replace function private.log_admin_delivery_gift()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(new);
  v_actor uuid := coalesce(private.activity_uuid(v_row ->> 'granted_by'), (select auth.uid()));
begin
  begin
    if v_actor is not null then
      insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason)
      values (v_actor, 'gift_delivery', 'user', coalesce(v_row ->> 'customer_id', '1'), 'هدية توصيل لزبون');
    end if;
  exception when others then
    null;
  end;
  return null;
end
$$;

revoke all on function private.activity_person_name(uuid) from public, anon, authenticated;
revoke all on function private.activity_uuid(text) from public, anon, authenticated;
revoke all on function private.log_admin_row_change() from public, anon, authenticated;
revoke all on function private.log_admin_driver_review() from public, anon, authenticated;
revoke all on function private.log_admin_announcement() from public, anon, authenticated;
revoke all on function private.log_admin_delivery_gift() from public, anon, authenticated;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['stores', 'store_items', 'store_offers', 'store_contacts', 'store_managers', 'delivery_hours'] loop
    if to_regclass('public.' || v_table) is not null then
      execute format('drop trigger if exists admin_activity_log on public.%I', v_table);
      execute format('create trigger admin_activity_log after insert or update or delete on public.%I '
                     'for each row execute function private.log_admin_row_change()', v_table);
    end if;
  end loop;

  if to_regclass('public.driver_profiles') is not null then
    drop trigger if exists admin_activity_review_log on public.driver_profiles;
    create trigger admin_activity_review_log after update of review_status on public.driver_profiles
      for each row when (old.review_status::text = 'pending' and new.review_status::text in ('approved', 'rejected'))
      execute function private.log_admin_driver_review();
  end if;

  if to_regclass('public.announcements') is not null then
    drop trigger if exists admin_activity_log on public.announcements;
    create trigger admin_activity_log after insert on public.announcements
      for each row execute function private.log_admin_announcement();
  end if;

  if to_regclass('private.delivery_gifts') is not null then
    drop trigger if exists admin_activity_log on private.delivery_gifts;
    create trigger admin_activity_log after insert on private.delivery_gifts
      for each row execute function private.log_admin_delivery_gift();
  end if;
end
$$;

create index if not exists admin_audit_log_actor_idx on public.admin_audit_log (actor_id, id desc);

-- ---------------------------------------------------------------------------------------------------------
-- 2) The read for the page. Owner only.
-- ---------------------------------------------------------------------------------------------------------

create or replace function private.admin_activity_kind(p_action text, p_entity_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_entity_type = 'order' then 'orders'
    when p_entity_type = 'driver_wallet' or p_action in ('settle_cash_order', 'reverse_cash_settlement') then 'money'
    when p_entity_type in ('store', 'stores', 'store_items', 'store_offers', 'store_contacts', 'store_managers') then 'stores'
    when p_entity_type = 'driver_invite' or p_action in ('driver_accept', 'driver_reject', 'owner_remove_driver') then 'drivers'
    when p_action in ('block_customer_orders', 'unblock_customer_orders', 'send_announcement', 'gift_delivery') then 'customers'
    else 'settings'
  end
$$;

revoke all on function private.admin_activity_kind(text, text) from public, anon, authenticated;

create or replace function public.owner_admin_activity(
  p_admin uuid default null,
  p_kind text default null,
  p_before bigint default null,
  p_limit integer default 40
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_rows jsonb;
  v_last bigint;
begin
  if not private.is_app_owner((select auth.uid())) then
    raise insufficient_privilege using message = 'Owner access required';
  end if;

  with picked as (
    select a.*
    from public.admin_audit_log a
    where a.actor_id is not null
      and (p_admin is null or a.actor_id = p_admin)
      and (p_before is null or a.id < p_before)
      and (p_kind is null or private.admin_activity_kind(a.action, a.entity_type) = p_kind)
    order by a.id desc
    limit v_limit
  )
  select min(a.id), coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id', a.id,
      'at', a.created_at,
      'actor_id', a.actor_id,
      'actor', private.activity_person_name(a.actor_id),
      'actor_owner', private.is_app_owner(a.actor_id),
      'action', a.action,
      'kind', private.admin_activity_kind(a.action, a.entity_type),
      'entity_type', a.entity_type,
      'entity_id', a.entity_id,
      'reason', a.reason,
      'before', a.before_data,
      'after', a.after_data,
      'person', case when a.entity_type in ('user', 'driver_wallet')
                     then private.activity_person_name(private.activity_uuid(a.entity_id)) end,
      'driver', private.activity_person_name(private.activity_uuid(
                  coalesce(a.after_data ->> 'driver_id', a.after_data ->> 'dispatch_driver_id'))),
      'driver_before', private.activity_person_name(private.activity_uuid(a.before_data ->> 'driver_id')),
      'store', (select s.name from public.stores s
                where s.id = private.activity_uuid(case when a.entity_type = 'store' then a.entity_id
                                                        else coalesce(a.after_data ->> 'store_id', a.before_data ->> 'store_id') end))
    )) order by a.id desc), '[]'::jsonb)
  into v_last, v_rows
  from picked a;

  return jsonb_build_object(
    'rows', v_rows,
    'more', exists (
      select 1 from public.admin_audit_log a
      where a.actor_id is not null
        and (p_admin is null or a.actor_id = p_admin)
        and a.id < coalesce(v_last, 0)
        and (p_kind is null or private.admin_activity_kind(a.action, a.entity_type) = p_kind)),
    'admins', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'user_id', r.user_id,
        'name', private.activity_person_name(r.user_id),
        'owner', private.is_app_owner(r.user_id))
        order by private.is_app_owner(r.user_id) desc, r.created_at, r.user_id), '[]'::jsonb)
      from public.user_roles r where r.role = 'super_admin'::public.app_role));
end
$$;

revoke all on function public.owner_admin_activity(uuid, text, bigint, integer) from public, anon;
grant execute on function public.owner_admin_activity(uuid, text, bigint, integer) to authenticated;
