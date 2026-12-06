-- Store owners and store orders.
--
-- Additive only. New: store_owners, store_invites, three nullable pause/sold-out columns, six nullable
-- order columns, owner RPCs, a store-order creator, and a notification trigger. Existing orders have
-- store_id = null and behave exactly as before (the only change to an existing function is a guard in
-- record_order_purchase that applies to store orders alone).
--
-- Who does what:
--   * administrator: creates a store, issues an invite code for its owner, and can only make the store
--     visible once it has an owner.
--   * owner (a normal account linked in store_owners): sees only own store's orders through
--     store_list_orders() (no customer address or phone), accepts/rejects, enters the purchase price when the
--     order is ready, hides sold-out items, and pauses the store. Owners never write tables directly.
--   * customer: creates a store order through create_store_order(); price/status columns are readable.
--   * driver: unchanged; for store orders the purchase amount must equal the owner's price.

-- ---------------------------------------------------------------- pause and sold-out
alter table public.stores add column paused_until timestamptz;
alter table public.store_items add column sold_out_until timestamptz;

-- ---------------------------------------------------------------- owners and invites
create table public.store_owners (
  store_id uuid not null references public.stores(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (store_id, user_id)
);
create index store_owners_user_idx on public.store_owners(user_id);
alter table public.store_owners enable row level security;
create policy store_owners_read on public.store_owners for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy store_owners_admin_write on public.store_owners for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
revoke all on public.store_owners from public, anon, authenticated;
grant select, insert, delete on public.store_owners to authenticated;

create table public.store_invites (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  code text not null unique check (code ~ '^[0-9A-F]{12}$'),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  redeemed_by uuid references auth.users(id) on delete set null,
  redeemed_at timestamptz,
  revoked_at timestamptz
);
create index store_invites_store_idx on public.store_invites(store_id, created_at desc);
create index store_invites_created_by_idx on public.store_invites(created_by) where created_by is not null;
create index store_invites_redeemed_by_idx on public.store_invites(redeemed_by) where redeemed_by is not null;
alter table public.store_invites enable row level security;
create policy store_invites_admin on public.store_invites for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
revoke all on public.store_invites from public, anon, authenticated;
grant select, insert, update, delete on public.store_invites to authenticated;

-- Owners can read their own (even hidden) store and its items.
create policy stores_owner_read on public.stores for select to authenticated
  using (exists (select 1 from public.store_owners o where o.store_id = stores.id and o.user_id = (select auth.uid())));
create policy store_items_owner_read on public.store_items for select to authenticated
  using (exists (select 1 from public.store_owners o where o.store_id = store_items.store_id and o.user_id = (select auth.uid())));

-- A store cannot be visible without an owner; losing the last owner hides it.
create function private.require_store_owner_to_show()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.visible and not exists (select 1 from public.store_owners where store_id = new.id) then
    raise exception 'A store needs an owner before it can be visible';
  end if;
  return new;
end;
$$;
revoke all on function private.require_store_owner_to_show() from public, anon, authenticated;
create trigger stores_require_owner_to_show before update of visible on public.stores
  for each row when (new.visible and not old.visible) execute function private.require_store_owner_to_show();
create trigger stores_require_owner_on_insert before insert on public.stores
  for each row when (new.visible) execute function private.require_store_owner_to_show();

create function private.hide_store_without_owner()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.store_owners where store_id = old.store_id) then
    update public.stores set visible = false where id = old.store_id and visible;
  end if;
  return old;
end;
$$;
revoke all on function private.hide_store_without_owner() from public, anon, authenticated;
create trigger store_owners_hide_orphan after delete on public.store_owners
  for each row execute function private.hide_store_without_owner();

-- Stores already visible before owners existed are hidden until an owner is linked.
update public.stores set visible = false where visible;

create function private.is_store_owner(p_store_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.store_owners where store_id = p_store_id and user_id = auth.uid())
$$;
revoke all on function private.is_store_owner(uuid) from public, anon;
grant execute on function private.is_store_owner(uuid) to authenticated;

-- ---------------------------------------------------------------- invites (admin issues, owner redeems)
create function public.admin_create_store_invite(p_store_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then raise exception 'Store not found'; end if;
  update public.store_invites set revoked_at = now()
    where store_id = p_store_id and redeemed_at is null and revoked_at is null;
  loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
    exit when not exists (select 1 from public.store_invites where code = v_code);
  end loop;
  insert into public.store_invites(store_id, code) values (p_store_id, v_code);
  return v_code;
end;
$$;
revoke all on function public.admin_create_store_invite(uuid) from public, anon;
grant execute on function public.admin_create_store_invite(uuid) to authenticated;

create function public.redeem_store_invite(p_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_invite public.store_invites%rowtype; v_name text;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  if private.is_admin() then raise exception 'Administrator accounts cannot own a store'; end if;
  if exists (select 1 from public.driver_profiles where user_id = v_user) then raise exception 'Driver accounts cannot own a store'; end if;
  select * into v_invite from public.store_invites
    where code = upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'))
      and redeemed_at is null and revoked_at is null and expires_at > now()
    for update;
  if not found then raise exception 'Invite is invalid, expired, or already used'; end if;
  update public.store_invites set redeemed_by = v_user, redeemed_at = now() where id = v_invite.id;
  insert into public.store_owners(store_id, user_id) values (v_invite.store_id, v_user) on conflict do nothing;
  select name into v_name from public.stores where id = v_invite.store_id;
  return v_name;
end;
$$;
revoke all on function public.redeem_store_invite(text) from public, anon;
grant execute on function public.redeem_store_invite(text) to authenticated;

-- ---------------------------------------------------------------- order columns
alter table public.orders
  add column store_id uuid references public.stores(id) on delete set null,
  add column store_status text check (store_status in ('new', 'preparing', 'ready', 'picked', 'rejected')),
  add column store_prep_minutes smallint check (store_prep_minutes between 5 and 180),
  add column store_price_minor bigint check (store_price_minor between 0 and 100000000),
  add column store_responded_at timestamptz,
  add column store_ready_at timestamptz;
create index orders_store_idx on public.orders(store_id, created_at desc) where store_id is not null;
grant select (store_id, store_status, store_prep_minutes, store_price_minor, store_responded_at, store_ready_at) on public.orders to authenticated;

-- ---------------------------------------------------------------- opening hours on the server (Damascus time)
create function private.store_is_open(p_open smallint, p_close smallint)
returns boolean language sql stable set search_path = '' as $$
  select case
    when p_open = p_close then true
    when p_open < p_close then h >= p_open and h < p_close
    else h >= p_open or h < p_close end
  from (select extract(hour from (now() at time zone 'Asia/Damascus'))::int as h) t
$$;
revoke all on function private.store_is_open(smallint, smallint) from public, anon;
grant execute on function private.store_is_open(smallint, smallint) to authenticated;

-- ---------------------------------------------------------------- customer creates a store order
create function public.create_store_order(
  p_store_id uuid, p_idempotency_key uuid, p_address_id uuid, p_request_text text,
  p_is_urgent boolean, p_loyalty_discount_tier_points integer
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store public.stores%rowtype; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_store from public.stores where id = p_store_id and visible;
  if not found then raise exception 'Store is not available'; end if;
  if not exists (select 1 from public.store_owners where store_id = p_store_id) then raise exception 'Store is not available'; end if;
  if v_store.paused_until is not null and v_store.paused_until > now() then raise exception 'Store is not accepting orders'; end if;
  if not private.store_is_open(v_store.open_hour, v_store.close_hour) then raise exception 'Store is closed'; end if;
  v_id := private.create_customer_order(p_idempotency_key, p_address_id, p_request_text, p_is_urgent, p_loyalty_discount_tier_points);
  update public.orders set store_id = p_store_id, store_status = 'new' where id = v_id and store_id is null;
  return v_id;
end;
$$;
revoke all on function public.create_store_order(uuid, uuid, uuid, text, boolean, integer) from public, anon;
grant execute on function public.create_store_order(uuid, uuid, uuid, text, boolean, integer) to authenticated;

-- ---------------------------------------------------------------- owner: list orders (no customer address or phone)
create function public.store_list_orders()
returns table(
  order_id uuid, store_id uuid, store_name text, request_text text, status text, store_status text,
  prep_minutes smallint, price_minor bigint, created_at timestamptz, driver_name text, driver_phone text
) language sql stable security definer set search_path = '' as $$
  select o.id, o.store_id, s.name, o.request_text, o.status, o.store_status, o.store_prep_minutes, o.store_price_minor, o.created_at,
         case when o.driver_id is not null then coalesce(nullif(trim(p.display_name), ''), 'السائق') end,
         case when o.driver_id is not null then dp.phone_e164 end
  from public.orders o
  join public.stores s on s.id = o.store_id
  left join public.profiles p on p.id = o.driver_id
  left join public.driver_profiles dp on dp.user_id = o.driver_id
  where o.store_id is not null
    and o.delivery_quote_set_at is not null
    and o.created_at > now() - interval '3 days'
    and exists (select 1 from public.store_owners so where so.store_id = o.store_id and so.user_id = auth.uid())
  order by o.created_at desc
  limit 60
$$;
revoke all on function public.store_list_orders() from public, anon;
grant execute on function public.store_list_orders() to authenticated;

-- ---------------------------------------------------------------- owner: accept or reject
create function public.store_respond_order(p_order_id uuid, p_accept boolean, p_prep_minutes smallint default null, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id and store_id is not null for update;
  if not found or not private.is_store_owner(v_order.store_id) then raise exception 'Order not found'; end if;
  if v_order.status in ('cancelled', 'delivered', 'settled') then raise exception 'Order is closed'; end if;
  if v_order.store_status is distinct from 'new' then raise exception 'Order was already answered'; end if;
  if p_accept then
    if p_prep_minutes is null or p_prep_minutes not between 5 and 180 then raise exception 'Preparation time is required'; end if;
    update public.orders set store_status = 'preparing', store_prep_minutes = p_prep_minutes, store_responded_at = now() where id = p_order_id;
    insert into public.order_events(order_id, actor_id, event_type, details)
      values (p_order_id, auth.uid(), 'store_accepted', jsonb_build_object('prep_minutes', p_prep_minutes));
  else
    update public.orders set store_status = 'rejected', store_responded_at = now() where id = p_order_id;
    insert into public.order_events(order_id, actor_id, event_type, details)
      values (p_order_id, auth.uid(), 'store_rejected', jsonb_build_object('reason', left(btrim(coalesce(p_reason, '')), 120)));
  end if;
end;
$$;
revoke all on function public.store_respond_order(uuid, boolean, smallint, text) from public, anon;
grant execute on function public.store_respond_order(uuid, boolean, smallint, text) to authenticated;

-- ---------------------------------------------------------------- owner: ready + purchase price
create function public.store_mark_order_ready(p_order_id uuid, p_price_minor bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype;
begin
  if p_price_minor is null or p_price_minor not between 0 and 100000000 then raise exception 'Invalid price'; end if;
  select * into v_order from public.orders where id = p_order_id and store_id is not null for update;
  if not found or not private.is_store_owner(v_order.store_id) then raise exception 'Order not found'; end if;
  if v_order.status in ('cancelled', 'delivered', 'settled') then raise exception 'Order is closed'; end if;
  if v_order.store_status is distinct from 'preparing' then raise exception 'Order is not being prepared'; end if;
  if v_order.purchase_amount_minor is not null then raise exception 'Purchase already recorded'; end if;
  update public.orders set store_status = 'ready', store_price_minor = p_price_minor, store_ready_at = now() where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, auth.uid(), 'store_ready', jsonb_build_object('price_minor', p_price_minor));
end;
$$;
revoke all on function public.store_mark_order_ready(uuid, bigint) from public, anon;
grant execute on function public.store_mark_order_ready(uuid, bigint) to authenticated;

create function public.store_mark_order_picked(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id and store_id is not null for update;
  if not found or not private.is_store_owner(v_order.store_id) then raise exception 'Order not found'; end if;
  if v_order.store_status is distinct from 'ready' then raise exception 'Order is not ready'; end if;
  update public.orders set store_status = 'picked' where id = p_order_id;
end;
$$;
revoke all on function public.store_mark_order_picked(uuid) from public, anon;
grant execute on function public.store_mark_order_picked(uuid) to authenticated;

-- ---------------------------------------------------------------- owner: pause the store, hide a sold-out item
create function public.store_set_paused(p_store_id uuid, p_until timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_store_owner(p_store_id) then raise exception 'Store not found'; end if;
  if p_until is not null and (p_until <= now() or p_until > now() + interval '2 days') then raise exception 'Invalid pause time'; end if;
  update public.stores set paused_until = p_until where id = p_store_id;
end;
$$;
revoke all on function public.store_set_paused(uuid, timestamptz) from public, anon;
grant execute on function public.store_set_paused(uuid, timestamptz) to authenticated;

-- Sold out lasts until 5 am Damascus time, so a forgotten switch fixes itself.
create function public.store_set_item_available(p_item_id uuid, p_available boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_store uuid; v_local timestamp; v_until timestamptz;
begin
  select store_id into v_store from public.store_items where id = p_item_id;
  if v_store is null or not private.is_store_owner(v_store) then raise exception 'Item not found'; end if;
  if p_available then
    update public.store_items set sold_out_until = null where id = p_item_id;
  else
    v_local := now() at time zone 'Asia/Damascus';
    v_until := (date_trunc('day', v_local) + interval '5 hours' + case when v_local::time >= time '05:00' then interval '1 day' else interval '0' end) at time zone 'Asia/Damascus';
    update public.store_items set sold_out_until = v_until where id = p_item_id;
  end if;
end;
$$;
revoke all on function public.store_set_item_available(uuid, boolean) from public, anon;
grant execute on function public.store_set_item_available(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------- driver guard: amount must match the store's price
create or replace function private.record_order_purchase(p_order_id uuid,p_purchase_amount_minor bigint)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid := auth.uid(); v_order public.orders%rowtype;
begin
  if p_purchase_amount_minor is null or p_purchase_amount_minor not between 0 and 100000000 then raise exception 'Invalid purchase amount'; end if;
  select * into v_order from public.orders where id=p_order_id and driver_id=v_actor for update;
  if not found then raise exception 'Assigned order not found'; end if;
  if not exists (select 1 from public.driver_profiles where user_id=v_actor and review_status='approved') then raise exception 'Approved driver required'; end if;
  if v_order.status <> 'shopping' then raise exception 'Order is not being shopped'; end if;
  if v_order.store_id is not null and v_order.store_price_minor is not null and p_purchase_amount_minor <> v_order.store_price_minor then
    raise exception 'Amount must match the store invoice';
  end if;
  update public.orders set purchase_amount_minor=p_purchase_amount_minor,purchased_at=null,purchase_approved_at=now() where id=p_order_id;
  insert into public.order_events(order_id,actor_id,event_type,details)
  values (p_order_id,v_actor,'purchase_amount_proposed_within_budget',
    jsonb_build_object('purchase_amount_minor',p_purchase_amount_minor,'budget_ceiling_minor',v_order.budget_ceiling_minor));
  return 'shopping';
end;
$$;

-- ---------------------------------------------------------------- notifications for store orders
-- Runs after the generic order notifier: owners hear about new orders and drivers, the customer, the driver and
-- the administrators get store-specific wording. Rows already inserted for the same event are updated.
create function private.notify_store_order_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype; v_store text; v_no text; v_reason text; v_mins text; v_price text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null then return new; end if;
  select name into v_store from public.stores where id = v_order.store_id;
  v_no := left(v_order.id::text, 6);
  v_mins := coalesce(new.details ->> 'prep_minutes', '');
  v_reason := nullif(btrim(coalesce(new.details ->> 'reason', '')), '');
  v_price := coalesce(new.details ->> 'price_minor', '');

  if new.event_type = 'offers_dispatched' then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select so.user_id, new.order_id, new.id, 'store_order_new', 'طلب جديد من لَبّيك', 'جهّز الطلب #' || v_no || '. افتح التطبيق للقبول وحدد وقت التحضير.'
    from public.store_owners so where so.store_id = v_order.store_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  elsif new.event_type = 'driver_accepted' then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select so.user_id, new.order_id, new.id, 'store_driver_assigned', 'سائق قبل الطلب', 'قبل سائق الطلب #' || v_no || '. اسمه ورقمه ظاهرين بالطلب.'
    from public.store_owners so where so.store_id = v_order.store_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  elsif new.event_type in ('store_accepted', 'store_rejected', 'store_ready') then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select t.rid, new.order_id, new.id, new.event_type, t.title, t.body
    from (
      select v_order.customer_id as rid,
        case new.event_type when 'store_accepted' then 'المحل عم يجهّز طلبك' when 'store_rejected' then 'المحل اعتذر عن طلبك' else 'طلبك جاهز' end as title,
        case new.event_type
          when 'store_accepted' then v_store || ' قبل طلبك وبيجهّزه خلال ' || v_mins || ' دقيقة.'
          when 'store_rejected' then 'اعتذر ' || v_store || ' عن الطلب' || coalesce('. السبب: ' || v_reason, '') || '. رح تتواصل معك الإدارة.'
          else 'جهّز ' || v_store || ' طلبك وصار جاهز للاستلام من السائق.' end as body
      union all
      select v_order.driver_id,
        case new.event_type when 'store_accepted' then 'المحل قبل الطلب' when 'store_rejected' then 'المحل اعتذر عن الطلب' else 'الطلب جاهز للاستلام' end,
        case new.event_type
          when 'store_accepted' then v_store || ' بيجهّز الطلب #' || v_no || ' خلال ' || v_mins || ' دقيقة.'
          when 'store_rejected' then 'اعتذر ' || v_store || ' عن الطلب #' || v_no || '. انتظر تعليمات الإدارة.'
          else 'الطلب #' || v_no || ' جاهز عند ' || v_store || '. المبلغ حسب فاتورة المحل: ' || to_char(coalesce(nullif(v_price, ''), '0')::bigint, 'FM999,999,999') || ' ل.س.' end
      where v_order.driver_id is not null
      union all
      select ur.user_id,
        case new.event_type when 'store_rejected' then 'محل رفض طلب' when 'store_accepted' then 'محل قبل طلب' else 'محل جهّز طلب' end,
        v_store || ' (#' || v_no || ')' || case new.event_type when 'store_rejected' then ' رفض الطلب' || coalesce(': ' || v_reason, '') || '. لازم متابعة أو إلغاء.' when 'store_accepted' then ' قبل الطلب خلال ' || v_mins || ' دقيقة.' else ' جهّز الطلب.' end
      from public.user_roles ur where ur.role = 'super_admin' and new.event_type = 'store_rejected'
    ) t
    where t.rid is not null and t.rid is distinct from new.actor_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null
    do update set title = excluded.title, body = excluded.body, event_type = excluded.event_type;
  end if;
  return new;
end;
$$;
revoke all on function private.notify_store_order_event() from public, anon, authenticated;
create trigger zz_notify_store_order_event after insert on public.order_events
  for each row when (new.event_type in ('offers_dispatched', 'driver_accepted', 'store_accepted', 'store_rejected', 'store_ready'))
  execute function private.notify_store_order_event();
