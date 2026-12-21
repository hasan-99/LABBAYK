-- Archiving is an admin visibility preference, independent of the order lifecycle.
create table private.admin_order_archive (
  order_id uuid primary key references public.orders(id) on delete cascade,
  archived_at timestamptz not null default now(),
  archived_by uuid not null
);
alter table private.admin_order_archive enable row level security;
revoke all on private.admin_order_archive from public, anon, authenticated;

-- Same owner as the download counters. Never trust a client-supplied email or role.
create function private.order_archive_owner(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    join public.user_roles r on r.user_id = u.id and r.role = 'super_admin'
    where u.id = p_user_id and u.email_confirmed_at is not null and u.deleted_at is null
      and encode(sha256(convert_to(lower(u.email), 'UTF8')), 'hex')
        = 'dc9b882ed867e2daba9ea82eeb06a492f0839d183baf8d85aae32842aa0db399'
  )
$$;
revoke all on function private.order_archive_owner(uuid) from public, anon, authenticated;

create function public.can_manage_order_archive() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.order_archive_owner(auth.uid())
$$;
create function private.is_archived_order(p_order_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.admin_order_archive where order_id = p_order_id)
$$;
revoke all on function public.can_manage_order_archive(), private.is_archived_order(uuid) from public, anon;
grant execute on function public.can_manage_order_archive(), private.is_archived_order(uuid) to authenticated;

-- Restrict even direct reads by ID. Existing customer/driver policies remain in force.
create policy orders_admin_archive on public.orders as restrictive for select to authenticated
  using (not (select private.is_admin()) or (select public.can_manage_order_archive()) or not private.is_archived_order(id));
create policy order_events_admin_archive on public.order_events as restrictive for select to authenticated
  using (not (select private.is_admin()) or (select public.can_manage_order_archive()) or not private.is_archived_order(order_id));
create policy order_disputes_admin_archive on public.order_disputes as restrictive for select to authenticated
  using (not (select private.is_admin()) or (select public.can_manage_order_archive()) or not private.is_archived_order(order_id));
create policy order_offers_admin_archive on public.order_offers as restrictive for select to authenticated
  using (not (select private.is_admin()) or (select public.can_manage_order_archive()) or not private.is_archived_order(order_id));
create policy notifications_admin_archive on public.notifications as restrictive for select to authenticated
  using (not (select private.is_admin()) or (select public.can_manage_order_archive()) or not private.is_archived_order(order_id));

-- Avoid sending the contents of a newly archived live order in a push to another admin.
create function private.filter_archived_order_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.is_archived_order(new.order_id)
     and exists (select 1 from public.user_roles where user_id = new.recipient_id and role = 'super_admin')
     and not private.order_archive_owner(new.recipient_id) then
    return null;
  end if;
  return new;
end
$$;
revoke all on function private.filter_archived_order_notification() from public, anon, authenticated;
create trigger filter_archived_order_notification before insert on public.notifications
  for each row when (new.order_id is not null) execute function private.filter_archived_order_notification();

-- Invalidate lists on every admin device without broadcasting an order ID or any order data.
create table public.admin_order_revision (
  singleton boolean primary key default true check (singleton),
  revision bigint not null default 0
);
insert into public.admin_order_revision default values;
alter table public.admin_order_revision enable row level security;
revoke all on public.admin_order_revision from public, anon, authenticated;
grant select on public.admin_order_revision to authenticated;
create policy revision_admin on public.admin_order_revision for select to authenticated
  using ((select private.is_admin()));
alter publication supabase_realtime add table public.admin_order_revision;

create function public.admin_set_order_archived(p_order_id uuid, p_archived boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_order_archive() then
    raise insufficient_privilege using message = 'Archive access denied';
  end if;
  if p_order_id is null or p_archived is null then
    raise invalid_parameter_value;
  end if;
  if p_archived then
    insert into private.admin_order_archive(order_id, archived_by) values (p_order_id, auth.uid())
    on conflict (order_id) do nothing;
  else
    delete from private.admin_order_archive where order_id = p_order_id;
  end if;
  if found then
    update public.admin_order_revision set revision = revision + 1 where singleton;
  end if;
  return p_archived;
end
$$;
revoke all on function public.admin_set_order_archived(uuid, boolean) from public, anon;
grant execute on function public.admin_set_order_archived(uuid, boolean) to authenticated;

-- Filter before paging so archived rows never occupy slots on a normal page.
create view public.admin_order_list with (security_invoker = true) as
select id, is_urgent, customer_id, address_id, accepted_at, delivered_at, delivery_proof_path,
       purchase_amount_minor, request_text, status, delivery_fee_minor, delivery_quote_set_at,
       driver_id, created_at, cash_collected_minor, delivery_note, loyalty_discount_minor,
       shopping_admin_alerted_at, delivery_admin_alerted_at, store_id, store_status,
       private.is_archived_order(id) as archived
from public.orders where (select private.is_admin());
revoke all on public.admin_order_list from public, anon, authenticated;
grant select on public.admin_order_list to authenticated;
