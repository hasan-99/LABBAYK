-- Each admin says whether they are available for work. While an admin is not available, no admin-work
-- notification reaches them at all: no row in their list and so no push or ring (every push is sent by a
-- trigger after the row is inserted). What is theirs personally still arrives: an announcement, an order they
-- placed as a customer, an order or offer they have as a driver, and their own shop's orders.
-- If no admin at all is available, the app owner's account still gets everything, so an order is never left
-- with nobody told. (If the owner account does not exist, everyone gets it.)

create table public.admin_duty (
  user_id uuid primary key references auth.users(id) on delete cascade,
  available boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.admin_duty enable row level security;
revoke all on public.admin_duty from public, anon, authenticated;

-- Same owner as the download counters: recognised by the hash of the sign-in email, never by anything the client sends.
create function private.is_app_owner(p_user_id uuid) returns boolean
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

-- An admin with no row has never switched off, so is available.
create function private.admin_available(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select d.available from public.admin_duty d where d.user_id = p_user_id), true)
$$;
revoke all on function private.admin_available(uuid) from public, anon, authenticated;

create function public.my_admin_duty() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise insufficient_privilege using message = 'Admin access required';
  end if;
  return private.admin_available((select auth.uid()));
end
$$;

create function public.set_my_admin_duty(p_available boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then
    raise insufficient_privilege using message = 'Admin access required';
  end if;
  if p_available is null then
    raise exception 'Invalid value';
  end if;
  insert into public.admin_duty (user_id, available) values ((select auth.uid()), p_available)
  on conflict (user_id) do update set available = excluded.available, updated_at = now();
  return p_available;
end
$$;
revoke all on function public.my_admin_duty(), public.set_my_admin_duty(boolean) from public, anon;
grant execute on function public.my_admin_duty(), public.set_my_admin_duty(boolean) to authenticated;

create function private.filter_off_duty_admin_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Almost every notification stops here: the recipient has not switched off.
  if not exists (select 1 from public.admin_duty d where d.user_id = new.recipient_id and not d.available) then
    return new;
  end if;
  if not exists (select 1 from public.user_roles ur where ur.user_id = new.recipient_id and ur.role = 'super_admin'::public.app_role) then
    return new;
  end if;
  -- Theirs personally, not admin work.
  if new.event_type = 'app_announcement' then
    return new;
  end if;
  if new.source_offer_id is not null and exists (
    select 1 from public.order_offers f where f.id = new.source_offer_id and f.driver_id = new.recipient_id
  ) then
    return new;
  end if;
  if new.order_id is not null and exists (
    select 1 from public.orders o
    where o.id = new.order_id and (o.customer_id = new.recipient_id or o.driver_id = new.recipient_id)
  ) then
    return new;
  end if;
  if new.order_id is not null
     and new.event_type in ('store_order_new', 'store_unanswered', 'store_collected', 'store_order_sent', 'store_order_cancelled', 'store_driver_coming')
     and exists (
       select 1 from public.orders o join public.store_managers m on m.store_id = o.store_id
       where o.id = new.order_id and m.user_id = new.recipient_id
     ) then
    return new;
  end if;
  -- Nobody is available: the owner is told anyway (or everyone, when there is no owner account).
  if not exists (
    select 1 from public.user_roles ur
    where ur.role = 'super_admin'::public.app_role and private.admin_available(ur.user_id)
  ) and (
    private.is_app_owner(new.recipient_id)
    or not exists (
      select 1 from public.user_roles ur
      where ur.role = 'super_admin'::public.app_role and private.is_app_owner(ur.user_id)
    )
  ) then
    return new;
  end if;
  return null;
end
$$;
revoke all on function private.filter_off_duty_admin_notification() from public, anon, authenticated;

create trigger filter_off_duty_admin_notification before insert on public.notifications
  for each row execute function private.filter_off_duty_admin_notification();

notify pgrst, 'reload schema';
