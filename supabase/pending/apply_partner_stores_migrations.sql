-- =====================================================================
-- لَبّيك: هجرات المتاجر الشريكة وصاحب المحل (10 أقسام) للصق في Supabase > SQL Editor
-- =====================================================================
-- الخطوة 1: شغّل استعلام الفحص تحت لتعرف أي الأقسام مطبّقة.
-- الخطوة 2: شغّل فقط الأقسام اللي عندها applied = false، قسماً قسماً وبالترتيب (1 ثم 2 ... 10).
--           لا تشغّل قسماً مطبّقاً: أوامره غير قابلة للتكرار.
-- ملاحظة: بعد القسم 3 المحلات الظاهرة حالياً بتنخفي لحد ما تربط لكل محل صاحب.
-- نسخة للقراءة؛ المصدر الحقيقي مجلد supabase/migrations.
-- =====================================================================

select '1) المتاجر والأصناف والعروض' as migration, to_regclass('public.stores') is not null as applied
union all select '2) لوغو المحل', exists (select 1 from information_schema.columns where table_schema='public' and table_name='stores' and column_name='logo_path')
union all select '3) صاحب المحل وطلبات المحلات', to_regclass('public.store_owners') is not null
union all select '4) متابعة: سعر عند القبول، رفض يلغي، تذكير', exists (select 1 from information_schema.columns where table_schema='public' and table_name='orders' and column_name='store_last_nag_at')
union all select '5) إشعار الإلغاء وإضافة أصناف', to_regprocedure('public.store_add_order_item(uuid,text,bigint)') is not null
union all select '6) إصلاحات المسارات (تنبيه صاحب المحل مرة وحدة، إعادة الطلب، حدّ التذكير)', pg_get_functiondef('public.create_store_order(uuid,uuid,uuid,text,boolean,integer)'::regprocedure) like '%a retry of a request%'
union all select '7) نوع محمصة', pg_get_constraintdef((select oid from pg_constraint where conname='stores_kind_check' and conrelid='public.stores'::regclass)) like '%roastery%'
union all select '8) أرقام المحلات (للإدارة فقط)', to_regclass('public.store_contacts') is not null
union all select '9) رقم صاحب المحل', exists (select 1 from information_schema.columns where table_schema='public' and table_name='store_owners' and column_name='phone')
union all select '10) سجل طلبات صاحب المحل', to_regprocedure('public.store_order_history(timestamptz,integer)') is not null;

-- =====================================================================
-- القسم 1: 20261206120000_partner_stores.sql
-- =====================================================================
-- Partner stores: stores, their items and their offers.
-- Additive only: three new tables, one validation helper, two triggers. No existing table, policy,
-- order logic or pricing changes. Orders keep using their free-text request; the app writes the chosen
-- items and the earned gift into that text.
--
-- Who can do what:
--   customers/drivers (authenticated): read VISIBLE stores, their items, and ACTIVE non-expired offers.
--   administrators: read and write everything (insert/update/delete through RLS, no RPC needed).
--   anon: nothing.
-- There are no prices on purpose: the driver records the real amount at purchase time.

create function private.tags_ok(p_tags text[])
returns boolean language sql immutable set search_path = '' as $$
  select cardinality(p_tags) <= 8
     and not exists (select 1 from unnest(p_tags) as t(x) where char_length(btrim(t.x)) not between 1 and 24)
$$;
revoke all on function private.tags_ok(text[]) from public, anon;
grant execute on function private.tags_ok(text[]) to authenticated;

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('bazouriya', 'restaurant', 'sweets', 'grocery', 'bakery', 'other')),
  area text not null check (char_length(btrim(area)) between 1 and 80),
  -- Local hour in Damascus (0-23). close_hour < open_hour means it closes after midnight;
  -- close_hour = open_hour means open all day.
  open_hour smallint not null default 9 check (open_hour between 0 and 23),
  close_hour smallint not null default 22 check (close_hour between 0 and 23),
  tags text[] not null default '{}' check (private.tags_ok(tags)),
  icon text not null default 'storefront' check (icon in ('storefront', 'restaurant', 'bakery_dining', 'shopping_cart', 'local_cafe', 'icecream')),
  tone text not null default 'lime' check (tone in ('lime', 'dark', 'mint', 'sun')),
  visible boolean not null default false,
  sort_order integer not null default 0,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index stores_visible_sort_idx on public.stores(visible, sort_order, created_at);
create index stores_created_by_idx on public.stores(created_by) where created_by is not null;

create table public.store_items (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  category text not null check (char_length(btrim(category)) between 1 and 40),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  unit text not null check (char_length(btrim(unit)) between 1 and 20),
  description text check (description is null or char_length(description) <= 80),
  emoji text not null check (char_length(emoji) between 1 and 8),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create index store_items_store_idx on public.store_items(store_id, sort_order, created_at);

create table public.store_offers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  item_id uuid not null references public.store_items(id) on delete cascade,
  need smallint not null check (need between 1 and 10),
  reward text not null check (char_length(btrim(reward)) between 1 and 60),
  emoji text not null default E'\U0001F381' check (char_length(emoji) between 1 and 8),
  ends_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index store_offers_store_idx on public.store_offers(store_id, created_at desc);
create index store_offers_item_idx on public.store_offers(item_id);

-- An offer must point at an item of the same store.
create function private.check_store_offer_item()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.store_items where id = new.item_id and store_id = new.store_id) then
    raise exception 'Offer item must belong to the same store';
  end if;
  return new;
end;
$$;
revoke all on function private.check_store_offer_item() from public, anon, authenticated;
create trigger store_offers_check_item before insert or update of item_id, store_id on public.store_offers
  for each row execute function private.check_store_offer_item();

create function private.touch_store_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
revoke all on function private.touch_store_updated_at() from public, anon, authenticated;
create trigger stores_touch_updated_at before update on public.stores
  for each row execute function private.touch_store_updated_at();

alter table public.stores enable row level security;
alter table public.store_items enable row level security;
alter table public.store_offers enable row level security;

create policy stores_read on public.stores for select to authenticated
  using (visible or (select private.is_admin()));
create policy stores_admin_write on public.stores for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy store_items_read on public.store_items for select to authenticated
  using ((select private.is_admin()) or exists (select 1 from public.stores s where s.id = store_id and s.visible));
create policy store_items_admin_write on public.store_items for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy store_offers_read on public.store_offers for select to authenticated
  using ((select private.is_admin()) or (
    active and (ends_at is null or ends_at > now())
    and exists (select 1 from public.stores s where s.id = store_id and s.visible)));
create policy store_offers_admin_write on public.store_offers for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

revoke all on public.stores, public.store_items, public.store_offers from public, anon, authenticated;
grant select, insert, update, delete on public.stores, public.store_items, public.store_offers to authenticated;

-- =====================================================================
-- القسم 2: 20261206130000_store_logos.sql
-- =====================================================================
-- Optional store logo. Additive: one nullable column and one public image bucket.
-- Logos are not sensitive (they are shown to every customer), so the bucket is public-read and
-- only administrators can add, replace or remove files. A store without a logo keeps its icon.

alter table public.stores
  add column logo_path text
  check (logo_path is null or (char_length(logo_path) <= 160 and logo_path !~ '(^/|\.\.)'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-logos', 'store-logos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy store_logos_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'store-logos' and (select private.is_admin()));
create policy store_logos_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'store-logos' and (select private.is_admin()))
  with check (bucket_id = 'store-logos' and (select private.is_admin()));
create policy store_logos_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'store-logos' and (select private.is_admin()));

-- =====================================================================
-- القسم 3: 20261207100000_store_owner_orders.sql
-- =====================================================================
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

-- =====================================================================
-- القسم 4: 20261208100000_store_owner_followups.sql
-- =====================================================================
-- Store orders, follow-up rules agreed after the first version:
--   * the owner prices an order when accepting it (no price, no acceptance); marking it ready needs no price;
--   * a rejection cancels the whole order for everyone, with the reason, and reaches the customer, the
--     driver(s) and every administrator;
--   * administrators hear at once when the store accepted and when a driver accepted, and the moment both
--     have (so they call the store);
--   * a store that has not answered 5 minutes after the order was dispatched keeps alerting the owner and
--     every administrator every 2 minutes until it answers;
--   * push notifications use stronger Android channels (urgent ones ring).

alter table public.orders
  add column store_reject_reason text,
  add column store_last_nag_at timestamptz;
grant select (store_reject_reason) on public.orders to authenticated;

-- ---------------------------------------------------------------- accept (with price) / reject (cancels)
drop function public.store_respond_order(uuid, boolean, smallint, text);
create function public.store_respond_order(p_order_id uuid, p_accept boolean, p_prep_minutes smallint default null, p_reason text default null, p_price_minor bigint default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_reason text; v_drivers uuid[]; v_event bigint;
begin
  select * into v_order from public.orders where id = p_order_id and store_id is not null for update;
  if not found or not private.is_store_owner(v_order.store_id) then raise exception 'Order not found'; end if;
  if v_order.status in ('cancelled', 'delivered', 'settled') then raise exception 'Order is closed'; end if;
  if v_order.store_status is distinct from 'new' then raise exception 'Order was already answered'; end if;
  if p_accept then
    if p_prep_minutes is null or p_prep_minutes not between 5 and 180 then raise exception 'Preparation time is required'; end if;
    if p_price_minor is null or p_price_minor not between 1 and 100000000 then raise exception 'Invalid price'; end if;
    update public.orders set store_status = 'preparing', store_prep_minutes = p_prep_minutes, store_price_minor = p_price_minor, store_responded_at = now() where id = p_order_id;
    insert into public.order_events(order_id, actor_id, event_type, details)
      values (p_order_id, auth.uid(), 'store_accepted', jsonb_build_object('prep_minutes', p_prep_minutes, 'price_minor', p_price_minor));
  else
    v_reason := left(coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'ما قدر المحل يجهّز الطلب'), 120);
    select coalesce(array_agg(distinct d), '{}') into v_drivers from (
      select driver_id as d from public.order_offers where order_id = p_order_id and status in ('pending', 'accepted')
      union select v_order.driver_id where v_order.driver_id is not null
    ) x where d is not null;
    -- the event first: its notifications still see the assigned driver
    insert into public.order_events(order_id, actor_id, event_type, details)
      values (p_order_id, auth.uid(), 'store_rejected', jsonb_build_object('reason', v_reason, 'previous_status', v_order.status))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select d, p_order_id, v_event, 'store_rejected', 'أُلغي الطلب', 'اعتذر المحل عن الطلب وانلغى. ما عاد مطلوب منك تنفيذه.' from unnest(v_drivers) d
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.order_offers set status = 'revoked', responded_at = coalesce(responded_at, now()) where order_id = p_order_id and status in ('pending', 'accepted');
    update public.orders set status = 'cancelled', driver_id = null, purchase_amount_minor = null, purchase_approved_at = null,
      store_status = 'rejected', store_reject_reason = v_reason, store_responded_at = now() where id = p_order_id;
  end if;
end;
$$;
revoke all on function public.store_respond_order(uuid, boolean, smallint, text, bigint) from public, anon;
grant execute on function public.store_respond_order(uuid, boolean, smallint, text, bigint) to authenticated;

-- ---------------------------------------------------------------- ready: no price any more
drop function public.store_mark_order_ready(uuid, bigint);
create function public.store_mark_order_ready(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id and store_id is not null for update;
  if not found or not private.is_store_owner(v_order.store_id) then raise exception 'Order not found'; end if;
  if v_order.status in ('cancelled', 'delivered', 'settled') then raise exception 'Order is closed'; end if;
  if v_order.store_status is distinct from 'preparing' then raise exception 'Order is not being prepared'; end if;
  update public.orders set store_status = 'ready', store_ready_at = now() where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, auth.uid(), 'store_ready', jsonb_build_object('price_minor', v_order.store_price_minor));
end;
$$;
revoke all on function public.store_mark_order_ready(uuid) from public, anon;
grant execute on function public.store_mark_order_ready(uuid) to authenticated;

-- ---------------------------------------------------------------- driver guard: the store must have priced the order
create or replace function private.record_order_purchase(p_order_id uuid,p_purchase_amount_minor bigint)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid:=auth.uid(); v_order public.orders%rowtype;
begin
  if p_purchase_amount_minor is null or p_purchase_amount_minor not between 0 and 100000000 then raise exception 'Invalid purchase amount'; end if;
  select * into v_order from public.orders where id=p_order_id and driver_id=v_actor for update;
  if not found then raise exception 'Assigned order not found'; end if;
  if not exists (select 1 from public.driver_profiles where user_id=v_actor and review_status='approved') then raise exception 'Approved driver required'; end if;
  if v_order.status <> 'shopping' then raise exception 'Order is not being shopped'; end if;
  if v_order.store_id is not null then
    if v_order.store_price_minor is null then raise exception 'Store has not priced the order'; end if;
    if p_purchase_amount_minor <> v_order.store_price_minor then raise exception 'Amount must match the store invoice'; end if;
  end if;
  update public.orders set purchase_amount_minor=p_purchase_amount_minor,purchased_at=null,purchase_approved_at=now() where id=p_order_id;
  insert into public.order_events(order_id,actor_id,event_type,details)
  values (p_order_id,v_actor,'purchase_amount_proposed_within_budget',
    jsonb_build_object('purchase_amount_minor',p_purchase_amount_minor,'budget_ceiling_minor',v_order.budget_ceiling_minor));
  return 'shopping';
end;
$$;

-- ---------------------------------------------------------------- notifications
drop trigger zz_notify_store_order_event on public.order_events;
drop trigger order_event_notification on public.order_events;
create trigger order_event_notification after insert on public.order_events
  for each row when (new.event_type not in (
    'no_driver_response', 'customer_wait_notice',
    'order_delay_driver_shopping', 'order_delay_admin_shopping',
    'order_delay_driver_delivery', 'order_delay_admin_delivery',
    'store_unanswered'
  ))
  execute function private.notify_order_event();

create or replace function private.notify_store_order_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype; v_store text; v_no text; v_reason text; v_mins text; v_price text; v_priced text; v_both boolean; v_driver text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null then return new; end if;
  select name into v_store from public.stores where id = v_order.store_id;
  v_no := left(v_order.id::text, 6);
  v_mins := coalesce(new.details ->> 'prep_minutes', '');
  v_reason := nullif(btrim(coalesce(new.details ->> 'reason', '')), '');
  v_price := coalesce(new.details ->> 'price_minor', '');
  v_priced := case when v_price ~ '^[0-9]+$' and v_price <> '' then to_char(v_price::bigint, 'FM999,999,999') || ' ل.س' else '' end;
  v_both := v_order.driver_id is not null and v_order.store_status in ('preparing', 'ready', 'picked');
  select coalesce(nullif(btrim(display_name), ''), 'سائق') into v_driver from public.profiles where id = v_order.driver_id;

  if new.event_type = 'offers_dispatched' then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select so.user_id, new.order_id, new.id, 'store_order_new', '🔔 طلب جديد من لَبّيك', 'وصل طلب #' || v_no || '. افتح التطبيق: حدد السعر ووقت التحضير ثم اقبل أو ارفض.'
    from public.store_owners so where so.store_id = v_order.store_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  elsif new.event_type = 'driver_accepted' then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select so.user_id, new.order_id, new.id, 'store_driver_assigned', 'سائق قبل الطلب', 'قبل السائق ' || coalesce(v_driver, '') || ' الطلب #' || v_no || '. اسمه ورقمه ظاهرين بالطلب.'
    from public.store_owners so where so.store_id = v_order.store_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select ur.user_id, new.order_id, new.id, case when v_both then 'store_both_accepted' else 'store_driver_assigned' end,
      case when v_both then '📞 المحل والسائق قبلوا الطلب' else 'سائق قبل طلب من محل' end,
      case when v_both then 'احكي مع ' || v_store || ' هلأ: الطلب #' || v_no || ' (السائق ' || coalesce(v_driver, '') || ').'
           else 'قبل ' || coalesce(v_driver, 'سائق') || ' الطلب #' || v_no || ' من ' || v_store || '. المحل لسا ما رد.' end
    from public.user_roles ur where ur.role = 'super_admin'
    on conflict (recipient_id, source_event_id) where source_event_id is not null
    do update set title = excluded.title, body = excluded.body, event_type = excluded.event_type;
  elsif new.event_type in ('store_accepted', 'store_rejected', 'store_ready') then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select t.rid, new.order_id, new.id, coalesce(t.etype, new.event_type), t.title, t.body
    from (
      select v_order.customer_id as rid, null::text as etype,
        case new.event_type when 'store_accepted' then 'المحل عم يجهّز طلبك' when 'store_rejected' then 'المحل اعتذر وانلغى طلبك' else 'طلبك جاهز' end as title,
        case new.event_type
          when 'store_accepted' then v_store || ' قبل طلبك وبيجهّزه خلال ' || v_mins || ' دقيقة. مشتريات المحل ' || v_priced || ' (بدون التوصيل).'
          when 'store_rejected' then 'اعتذر ' || v_store || ' عن طلبك وانلغى الطلب' || coalesce('. السبب: ' || v_reason, '') || '.'
          else 'جهّز ' || v_store || ' طلبك وصار جاهز للاستلام من السائق.' end as body
      union all
      select v_order.driver_id, null,
        case new.event_type when 'store_accepted' then 'المحل قبل الطلب' when 'store_rejected' then 'أُلغي الطلب' else 'الطلب جاهز للاستلام' end,
        case new.event_type
          when 'store_accepted' then v_store || ' بيجهّز الطلب #' || v_no || ' خلال ' || v_mins || ' دقيقة. المبلغ حسب فاتورة المحل: ' || v_priced || '.'
          when 'store_rejected' then 'اعتذر ' || v_store || ' عن الطلب #' || v_no || ' وانلغى. ما عاد مطلوب منك تنفيذه.'
          else 'الطلب #' || v_no || ' جاهز عند ' || v_store || '. المبلغ حسب فاتورة المحل: ' || v_priced || '.' end
      where v_order.driver_id is not null
      union all
      select ur.user_id,
        case when new.event_type = 'store_accepted' and v_both then 'store_both_accepted' end,
        case new.event_type when 'store_rejected' then 'محل رفض طلب وانلغى' when 'store_accepted' then case when v_both then '📞 المحل والسائق قبلوا الطلب' else 'محل قبل طلب' end else 'محل جهّز طلب' end,
        case new.event_type
          when 'store_rejected' then v_store || ' رفض الطلب #' || v_no || coalesce(': ' || v_reason, '') || '. انلغى الطلب والزبون اتبلّغ.'
          when 'store_accepted' then case when v_both then 'احكي مع ' || v_store || ' هلأ: الطلب #' || v_no || ' (السائق ' || coalesce(v_driver, '') || '). المبلغ ' || v_priced || '.'
            else v_store || ' قبل الطلب #' || v_no || ' (' || v_priced || '، ' || v_mins || ' دقيقة). لسا ما قبل سائق.' end
          else v_store || ' جهّز الطلب #' || v_no || '.' end
      from public.user_roles ur where ur.role = 'super_admin' and new.event_type in ('store_rejected', 'store_accepted')
    ) t
    where t.rid is not null and t.rid is distinct from new.actor_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null
    do update set title = excluded.title, body = excluded.body, event_type = excluded.event_type;
  elsif new.event_type = 'store_unanswered' then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select so.user_id, new.order_id, new.id, 'store_unanswered', '🔔 طلب بانتظار ردّك!', 'الطلب #' || v_no || ' لسا ما رديت عليه. افتح التطبيق: قبول أو رفض.'
    from public.store_owners so where so.store_id = v_order.store_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select ur.user_id, new.order_id, new.id, 'store_unanswered', '⚠️ محل ما رد على طلب',
      v_store || ' ما رد على الطلب #' || v_no || ' من ' || coalesce(new.details ->> 'minutes', '5') || ' دقيقة. اتصل فيه.'
    from public.user_roles ur where ur.role = 'super_admin'
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  end if;
  return new;
end;
$$;
revoke all on function private.notify_store_order_event() from public, anon, authenticated;
create trigger zz_notify_store_order_event after insert on public.order_events
  for each row when (new.event_type in ('offers_dispatched', 'driver_accepted', 'store_accepted', 'store_rejected', 'store_ready', 'store_unanswered'))
  execute function private.notify_store_order_event();

-- ---------------------------------------------------------------- the store has not answered
create or replace function private.nag_unanswered_store_orders()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_order record; v_count integer := 0;
begin
  for v_order in
    select o.id, greatest(5, floor(extract(epoch from (now() - o.delivery_quote_set_at)) / 60))::int as minutes
    from public.orders o
    where o.store_id is not null and o.store_status = 'new' and o.status not in ('cancelled', 'delivered', 'settled')
      and o.delivery_quote_set_at is not null and o.delivery_quote_set_at <= now() - interval '5 minutes'
      and (o.store_last_nag_at is null or o.store_last_nag_at <= now() - interval '2 minutes')
    for update of o skip locked
  loop
    update public.orders set store_last_nag_at = now() where id = v_order.id;
    insert into public.order_events(order_id, event_type, details) values (v_order.id, 'store_unanswered', jsonb_build_object('minutes', v_order.minutes));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
create function public.nag_unanswered_store_orders()
returns integer language sql security invoker set search_path = '' as $$ select private.nag_unanswered_store_orders(); $$;
revoke all on function private.nag_unanswered_store_orders() from public, anon;
revoke all on function public.nag_unanswered_store_orders() from public, anon;
grant execute on function private.nag_unanswered_store_orders() to authenticated;
grant execute on function public.nag_unanswered_store_orders() to authenticated;
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('nag-unanswered-store-orders', '* * * * *', 'select private.nag_unanswered_store_orders()');
exception when others then
  raise notice 'pg_cron is not available (%); the apps call nag_unanswered_store_orders() instead', sqlerrm;
end;
$$;

-- ---------------------------------------------------------------- stronger push channels
-- Urgent events ring on a dedicated max-importance channel; everything else uses the (now max-importance)
-- general channel. Devices without the new channels fall back to the app's default channel.
create or replace function private.dispatch_expo_push_for_notification()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_messages jsonb;
  v_urgent boolean := new.event_type in ('store_order_new', 'store_unanswered', 'store_both_accepted', 'no_driver_response', 'order_requested');
begin
  select coalesce(
    jsonb_agg(jsonb_build_object(
      'to', devices.expo_push_token,
      'title', new.title,
      'body', new.body,
      'sound', case when v_urgent then 'order_ring.wav' else 'default' end,
      'priority', 'high',
      'ttl', case when v_urgent then 3600 else 1800 end,
      'channelId', case when v_urgent then 'urgent_ring' else 'order_alerts' end,
      'interruptionLevel', case when v_urgent then 'time-sensitive' else 'active' end,
      'data', jsonb_build_object(
        'notificationId', new.id::text,
        'orderId', new.order_id::text,
        'eventType', new.event_type
      )
    )),
    '[]'::jsonb
  )
  into v_messages
  from (
    select expo_push_token from public.push_tokens where user_id = new.recipient_id order by updated_at desc limit 20
  ) as devices;
  if jsonb_array_length(v_messages) = 0 then return new; end if;
  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    body := v_messages,
    headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  raise warning 'Push dispatch failed for notification %: %', new.id, sqlerrm;
  return new;
end;
$$;

-- =====================================================================
-- القسم 5: 20261208110000_store_cancel_alert_and_additions.sql
-- =====================================================================
-- Store orders: (1) the owner is told when the customer or an administrator cancels an order he is working on;
-- (2) the owner can add an item (with its price) to an order he accepted. The line is appended to the order
-- text, the store price goes up by that amount, and the customer, the driver and the administrators are told
-- (the apps read both from the order, so every screen shows the new total).

create function public.store_add_order_item(p_order_id uuid, p_text text, p_price_minor bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_text text := btrim(coalesce(p_text, '')); v_line text; v_total bigint;
begin
  if char_length(v_text) not between 2 and 60 then raise exception 'Invalid item text'; end if;
  if p_price_minor is null or p_price_minor not between 1 and 10000000 then raise exception 'Invalid price'; end if;
  select * into v_order from public.orders where id = p_order_id and store_id is not null for update;
  if not found or not private.is_store_owner(v_order.store_id) then raise exception 'Order not found'; end if;
  if v_order.status in ('cancelled', 'delivered', 'settled', 'purchased', 'delivering', 'disputed') then raise exception 'Order is closed'; end if;
  if v_order.store_status not in ('preparing', 'ready') or v_order.store_price_minor is null then raise exception 'Order is not being prepared'; end if;
  if v_order.purchase_amount_minor is not null then raise exception 'Purchase already recorded'; end if;
  v_total := v_order.store_price_minor + p_price_minor;
  if v_total > 100000000 then raise exception 'Invalid price'; end if;
  v_line := E'\n➕ من المحل: ' || v_text || ' (' || to_char(p_price_minor, 'FM999,999,999') || ' ل.س)';
  if char_length(v_order.request_text) + char_length(v_line) > 4000 then raise exception 'Order text is too long'; end if;
  update public.orders set request_text = request_text || v_line, store_price_minor = v_total where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, auth.uid(), 'store_item_added', jsonb_build_object('text', v_text, 'price_minor', p_price_minor, 'total_minor', v_total));
end;
$$;
revoke all on function public.store_add_order_item(uuid, text, bigint) from public, anon;
grant execute on function public.store_add_order_item(uuid, text, bigint) to authenticated;

create function private.notify_store_order_extras()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_store text; v_no text; v_reason text; v_text text; v_added text; v_total text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null then return new; end if;
  select name into v_store from public.stores where id = v_order.store_id;
  v_no := left(v_order.id::text, 6);
  if new.event_type in ('customer_cancelled', 'admin_cancelled') then
    if v_order.store_status in ('new', 'preparing', 'ready') then
      v_reason := nullif(btrim(coalesce(new.details ->> 'reason', '')), '');
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select so.user_id, new.order_id, new.id, 'store_order_cancelled', '❌ انلغى الطلب #' || v_no,
        case new.event_type when 'customer_cancelled' then 'الزبون ألغى الطلب' else 'الإدارة ألغت الطلب' end || '. وقّف تجهيزو' || coalesce('. السبب: ' || left(v_reason, 120), '') || '.'
      from public.store_owners so where so.store_id = v_order.store_id
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    end if;
  elsif new.event_type = 'store_item_added' then
    v_text := coalesce(new.details ->> 'text', '');
    v_added := to_char(coalesce((new.details ->> 'price_minor')::bigint, 0), 'FM999,999,999');
    v_total := to_char(coalesce((new.details ->> 'total_minor')::bigint, 0), 'FM999,999,999');
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select t.rid, new.order_id, new.id, 'store_item_added', 'المحل أضاف شي لطلبك',
      v_store || ' أضاف «' || v_text || '» (' || v_added || ' ل.س) للطلب #' || v_no || '. مشتريات المحل صارت ' || v_total || ' ل.س.'
    from (
      select v_order.customer_id as rid
      union select v_order.driver_id where v_order.driver_id is not null
      union select ur.user_id from public.user_roles ur where ur.role = 'super_admin'
    ) t
    where t.rid is not null and t.rid is distinct from new.actor_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null
    do update set title = excluded.title, body = excluded.body, event_type = excluded.event_type;
  end if;
  return new;
end;
$$;
revoke all on function private.notify_store_order_extras() from public, anon, authenticated;
create trigger zz_notify_store_order_extras after insert on public.order_events
  for each row when (new.event_type in ('customer_cancelled', 'admin_cancelled', 'store_item_added'))
  execute function private.notify_store_order_extras();

-- the cancellation alert rings like the other urgent ones
create or replace function private.dispatch_expo_push_for_notification()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_messages jsonb;
  v_urgent boolean := new.event_type in ('store_order_new', 'store_unanswered', 'store_both_accepted', 'store_order_cancelled', 'no_driver_response', 'order_requested');
begin
  select coalesce(
    jsonb_agg(jsonb_build_object(
      'to', devices.expo_push_token,
      'title', new.title,
      'body', new.body,
      'sound', case when v_urgent then 'order_ring.wav' else 'default' end,
      'priority', 'high',
      'ttl', case when v_urgent then 3600 else 1800 end,
      'channelId', case when v_urgent then 'urgent_ring' else 'order_alerts' end,
      'interruptionLevel', case when v_urgent then 'time-sensitive' else 'active' end,
      'data', jsonb_build_object('notificationId', new.id::text, 'orderId', new.order_id::text, 'eventType', new.event_type)
    )),
    '[]'::jsonb
  )
  into v_messages
  from (select expo_push_token from public.push_tokens where user_id = new.recipient_id order by updated_at desc limit 20) as devices;
  if jsonb_array_length(v_messages) = 0 then return new; end if;
  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    body := v_messages,
    headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  raise warning 'Push dispatch failed for notification %: %', new.id, sqlerrm;
  return new;
end;
$$;

-- =====================================================================
-- القسم 6: 20261209100000_store_flow_fixes.sql
-- =====================================================================
-- Store orders: fixes found while walking the flows end to end.
--   1. create_store_order returns the existing order for a retried request (no duplicate, no false "store paused" error).
--   2. The owner is notified once, when the order is priced (also when no driver is online yet); a re-dispatch or an
--      already-answered order does not ring again.
--   3. The owner is told about a cancellation only if he could already see the order.
--   4. Unanswered-store reminders stop after 2 hours (the administrators handle it by phone by then).
--   5. A store order is not reported as a shopping delay while the store is still preparing it.

create or replace function public.create_store_order(
  p_store_id uuid, p_idempotency_key uuid, p_address_id uuid, p_request_text text,
  p_is_urgent boolean, p_loyalty_discount_tier_points integer
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store public.stores%rowtype; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  -- a retry of a request that already went through (the answer was lost on the way back)
  select id into v_id from public.orders where customer_id = auth.uid() and idempotency_key = p_idempotency_key and store_id = p_store_id;
  if v_id is not null then return v_id; end if;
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

create or replace function private.notify_store_order_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype; v_store text; v_no text; v_reason text; v_mins text; v_price text; v_priced text; v_both boolean; v_driver text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null then return new; end if;
  select name into v_store from public.stores where id = v_order.store_id;
  v_no := left(v_order.id::text, 6);
  v_mins := coalesce(new.details ->> 'prep_minutes', '');
  v_reason := nullif(btrim(coalesce(new.details ->> 'reason', '')), '');
  v_price := coalesce(new.details ->> 'price_minor', '');
  v_priced := case when v_price ~ '^[0-9]+$' and v_price <> '' then to_char(v_price::bigint, 'FM999,999,999') || ' ل.س' else '' end;
  v_both := v_order.driver_id is not null and v_order.store_status in ('preparing', 'ready', 'picked');
  select coalesce(nullif(btrim(display_name), ''), 'سائق') into v_driver from public.profiles where id = v_order.driver_id;

  if new.event_type in ('delivery_quote_set', 'offers_dispatched') then
    -- The owner hears once, as soon as the order is priced (even if no driver is online yet), and never again for
    -- a re-dispatch or once the store has answered.
    if v_order.store_status = 'new' and v_order.status not in ('cancelled', 'delivered', 'settled') then
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select so.user_id, new.order_id, new.id, 'store_order_new', '🔔 طلب جديد من لَبّيك', 'وصل طلب #' || v_no || '. افتح التطبيق: حدد السعر ووقت التحضير ثم اقبل أو ارفض.'
      from public.store_owners so where so.store_id = v_order.store_id
        and not exists (select 1 from public.notifications n where n.order_id = new.order_id and n.recipient_id = so.user_id and n.event_type = 'store_order_new')
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    end if;
  elsif new.event_type = 'driver_accepted' then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select so.user_id, new.order_id, new.id, 'store_driver_assigned', 'سائق قبل الطلب', 'قبل السائق ' || coalesce(v_driver, '') || ' الطلب #' || v_no || '. اسمه ورقمه ظاهرين بالطلب.'
    from public.store_owners so where so.store_id = v_order.store_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select ur.user_id, new.order_id, new.id, case when v_both then 'store_both_accepted' else 'store_driver_assigned' end,
      case when v_both then '📞 المحل والسائق قبلوا الطلب' else 'سائق قبل طلب من محل' end,
      case when v_both then 'احكي مع ' || v_store || ' هلأ: الطلب #' || v_no || ' (السائق ' || coalesce(v_driver, '') || ').'
           else 'قبل ' || coalesce(v_driver, 'سائق') || ' الطلب #' || v_no || ' من ' || v_store || '. المحل لسا ما رد.' end
    from public.user_roles ur where ur.role = 'super_admin'
    on conflict (recipient_id, source_event_id) where source_event_id is not null
    do update set title = excluded.title, body = excluded.body, event_type = excluded.event_type;
  elsif new.event_type in ('store_accepted', 'store_rejected', 'store_ready') then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select t.rid, new.order_id, new.id, coalesce(t.etype, new.event_type), t.title, t.body
    from (
      select v_order.customer_id as rid, null::text as etype,
        case new.event_type when 'store_accepted' then 'المحل عم يجهّز طلبك' when 'store_rejected' then 'المحل اعتذر وانلغى طلبك' else 'طلبك جاهز' end as title,
        case new.event_type
          when 'store_accepted' then v_store || ' قبل طلبك وبيجهّزه خلال ' || v_mins || ' دقيقة. مشتريات المحل ' || v_priced || ' (بدون التوصيل).'
          when 'store_rejected' then 'اعتذر ' || v_store || ' عن طلبك وانلغى الطلب' || coalesce('. السبب: ' || v_reason, '') || '.'
          else 'جهّز ' || v_store || ' طلبك وصار جاهز للاستلام من السائق.' end as body
      union all
      select v_order.driver_id, null,
        case new.event_type when 'store_accepted' then 'المحل قبل الطلب' when 'store_rejected' then 'أُلغي الطلب' else 'الطلب جاهز للاستلام' end,
        case new.event_type
          when 'store_accepted' then v_store || ' بيجهّز الطلب #' || v_no || ' خلال ' || v_mins || ' دقيقة. المبلغ حسب فاتورة المحل: ' || v_priced || '.'
          when 'store_rejected' then 'اعتذر ' || v_store || ' عن الطلب #' || v_no || ' وانلغى. ما عاد مطلوب منك تنفيذه.'
          else 'الطلب #' || v_no || ' جاهز عند ' || v_store || '. المبلغ حسب فاتورة المحل: ' || v_priced || '.' end
      where v_order.driver_id is not null
      union all
      select ur.user_id,
        case when new.event_type = 'store_accepted' and v_both then 'store_both_accepted' end,
        case new.event_type when 'store_rejected' then 'محل رفض طلب وانلغى' when 'store_accepted' then case when v_both then '📞 المحل والسائق قبلوا الطلب' else 'محل قبل طلب' end else 'محل جهّز طلب' end,
        case new.event_type
          when 'store_rejected' then v_store || ' رفض الطلب #' || v_no || coalesce(': ' || v_reason, '') || '. انلغى الطلب والزبون اتبلّغ.'
          when 'store_accepted' then case when v_both then 'احكي مع ' || v_store || ' هلأ: الطلب #' || v_no || ' (السائق ' || coalesce(v_driver, '') || '). المبلغ ' || v_priced || '.'
            else v_store || ' قبل الطلب #' || v_no || ' (' || v_priced || '، ' || v_mins || ' دقيقة). لسا ما قبل سائق.' end
          else v_store || ' جهّز الطلب #' || v_no || '.' end
      from public.user_roles ur where ur.role = 'super_admin' and new.event_type in ('store_rejected', 'store_accepted')
    ) t
    where t.rid is not null and t.rid is distinct from new.actor_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null
    do update set title = excluded.title, body = excluded.body, event_type = excluded.event_type;
  elsif new.event_type = 'store_unanswered' then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select so.user_id, new.order_id, new.id, 'store_unanswered', '🔔 طلب بانتظار ردّك!', 'الطلب #' || v_no || ' لسا ما رديت عليه. افتح التطبيق: قبول أو رفض.'
    from public.store_owners so where so.store_id = v_order.store_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select ur.user_id, new.order_id, new.id, 'store_unanswered', '⚠️ محل ما رد على طلب',
      v_store || ' ما رد على الطلب #' || v_no || ' من ' || coalesce(new.details ->> 'minutes', '5') || ' دقيقة. اتصل فيه.'
    from public.user_roles ur where ur.role = 'super_admin'
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  end if;
  return new;
end;
$$;

drop trigger zz_notify_store_order_event on public.order_events;
create trigger zz_notify_store_order_event after insert on public.order_events
  for each row when (new.event_type in ('delivery_quote_set', 'offers_dispatched', 'driver_accepted', 'store_accepted', 'store_rejected', 'store_ready', 'store_unanswered'))
  execute function private.notify_store_order_event();

create or replace function private.notify_store_order_extras()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_store text; v_no text; v_reason text; v_text text; v_added text; v_total text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null then return new; end if;
  select name into v_store from public.stores where id = v_order.store_id;
  v_no := left(v_order.id::text, 6);
  if new.event_type in ('customer_cancelled', 'admin_cancelled') then
    -- only if the owner could already see the order (it is visible once priced)
    if v_order.store_status in ('new', 'preparing', 'ready') and v_order.delivery_quote_set_at is not null then
      v_reason := nullif(btrim(coalesce(new.details ->> 'reason', '')), '');
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select so.user_id, new.order_id, new.id, 'store_order_cancelled', '❌ انلغى الطلب #' || v_no,
        case new.event_type when 'customer_cancelled' then 'الزبون ألغى الطلب' else 'الإدارة ألغت الطلب' end || '. وقّف تجهيزو' || coalesce('. السبب: ' || left(v_reason, 120), '') || '.'
      from public.store_owners so where so.store_id = v_order.store_id
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    end if;
  elsif new.event_type = 'store_item_added' then
    v_text := coalesce(new.details ->> 'text', '');
    v_added := to_char(coalesce((new.details ->> 'price_minor')::bigint, 0), 'FM999,999,999');
    v_total := to_char(coalesce((new.details ->> 'total_minor')::bigint, 0), 'FM999,999,999');
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select t.rid, new.order_id, new.id, 'store_item_added', 'المحل أضاف شي لطلبك',
      v_store || ' أضاف «' || v_text || '» (' || v_added || ' ل.س) للطلب #' || v_no || '. مشتريات المحل صارت ' || v_total || ' ل.س.'
    from (
      select v_order.customer_id as rid
      union select v_order.driver_id where v_order.driver_id is not null
      union select ur.user_id from public.user_roles ur where ur.role = 'super_admin'
    ) t
    where t.rid is not null and t.rid is distinct from new.actor_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null
    do update set title = excluded.title, body = excluded.body, event_type = excluded.event_type;
  end if;
  return new;
end;
$$;

create or replace function private.nag_unanswered_store_orders()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_order record; v_count integer := 0;
begin
  for v_order in
    select o.id, greatest(5, floor(extract(epoch from (now() - o.delivery_quote_set_at)) / 60))::int as minutes
    from public.orders o
    where o.store_id is not null and o.store_status = 'new' and o.status not in ('cancelled', 'delivered', 'settled')
      and o.delivery_quote_set_at is not null and o.delivery_quote_set_at <= now() - interval '5 minutes'
      and o.delivery_quote_set_at > now() - interval '2 hours'
      and (o.store_last_nag_at is null or o.store_last_nag_at <= now() - interval '2 minutes')
    for update of o skip locked
  loop
    update public.orders set store_last_nag_at = now() where id = v_order.id;
    insert into public.order_events(order_id, event_type, details) values (v_order.id, 'store_unanswered', jsonb_build_object('minutes', v_order.minutes));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create or replace function private.flag_order_delay_alerts()
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_order record;
  v_event bigint;
  v_count integer := 0;
  v_body text;
begin
  for v_order in
    select o.id, o.driver_id, o.status,
      o.shopping_driver_alerted_at, o.shopping_admin_alerted_at,
      o.delivery_driver_alerted_at, o.delivery_admin_alerted_at,
      case when o.status = 'shopping' then
        -- a store order is not late while the store is still preparing it: count from when it should be ready
        greatest(e.shopping_started_at, case when o.store_id is not null and o.store_status = 'preparing' and o.store_responded_at is not null and o.store_prep_minutes is not null
          then o.store_responded_at + o.store_prep_minutes * interval '1 minute' end)
        else e.delivery_started_at end as stage_started_at
    from public.orders o
    cross join lateral (
      select
        max(oe.created_at) filter (where oe.event_type = 'shopping_started') as shopping_started_at,
        max(oe.created_at) filter (where oe.event_type = 'delivery_started') as delivery_started_at
      from public.order_events oe where oe.order_id = o.id
    ) e
    where o.driver_id is not null
      and (
        (o.status = 'shopping' and e.shopping_started_at is not null and greatest(e.shopping_started_at, case when o.store_id is not null and o.store_status = 'preparing' and o.store_responded_at is not null and o.store_prep_minutes is not null then o.store_responded_at + o.store_prep_minutes * interval '1 minute' end) <= now() - interval '30 minutes'
          and (o.shopping_driver_alerted_at is null or (o.shopping_admin_alerted_at is null and greatest(e.shopping_started_at, case when o.store_id is not null and o.store_status = 'preparing' and o.store_responded_at is not null and o.store_prep_minutes is not null then o.store_responded_at + o.store_prep_minutes * interval '1 minute' end) <= now() - interval '40 minutes')))
        or
        (o.status = 'delivering' and e.delivery_started_at is not null and e.delivery_started_at <= now() - interval '30 minutes'
          and (o.delivery_driver_alerted_at is null or (o.delivery_admin_alerted_at is null and e.delivery_started_at <= now() - interval '45 minutes')))
      )
    order by o.updated_at
    for update of o skip locked
  loop
    if v_order.status = 'shopping' then
      if v_order.shopping_driver_alerted_at is null and v_order.stage_started_at <= now() - interval '30 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_driver_shopping', jsonb_build_object('stage', 'shopping', 'threshold_minutes', 30))
          returning id into v_event;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' صارله أكثر من 30 دقيقة بالتسوّق. حدّث الحالة أو تواصل مع الإدارة.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          values (v_order.driver_id, v_order.id, v_event, 'order_delay_driver_shopping', 'تأخير في تنفيذ الطلب', v_body)
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set shopping_driver_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
      if v_order.shopping_admin_alerted_at is null and v_order.stage_started_at <= now() - interval '40 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_admin_shopping', jsonb_build_object('stage', 'shopping', 'threshold_minutes', 40))
          returning id into v_event;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' متأخر في التسوّق منذ أكثر من 40 دقيقة. افتح الطلب للمتابعة.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          select ur.user_id, v_order.id, v_event, 'order_delay_admin_shopping', 'طلب متأخر في التسوّق', v_body
          from public.user_roles ur where ur.role = 'super_admin'
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set shopping_admin_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
    elsif v_order.status = 'delivering' then
      if v_order.delivery_driver_alerted_at is null and v_order.stage_started_at <= now() - interval '30 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_driver_delivery', jsonb_build_object('stage', 'delivering', 'threshold_minutes', 30))
          returning id into v_event;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' صارله أكثر من 30 دقيقة بالطريق. حدّث حالته أو تواصل مع الإدارة.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          values (v_order.driver_id, v_order.id, v_event, 'order_delay_driver_delivery', 'تأخير في توصيل الطلب', v_body)
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set delivery_driver_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
      if v_order.delivery_admin_alerted_at is null and v_order.stage_started_at <= now() - interval '45 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_admin_delivery', jsonb_build_object('stage', 'delivering', 'threshold_minutes', 45))
          returning id into v_event;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' متأخر بالتوصيل منذ أكثر من 45 دقيقة. افتح الطلب للمتابعة.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          select ur.user_id, v_order.id, v_event, 'order_delay_admin_delivery', 'طلب متأخر بالتوصيل', v_body
          from public.user_roles ur where ur.role = 'super_admin'
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set delivery_admin_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
    end if;
  end loop;
  return v_count;
end;
$$;

-- =====================================================================
-- القسم 7: 20261209110000_store_kind_roastery.sql
-- =====================================================================
-- New store kind: roastery (محمصة). Additive: widens the allowed kinds of public.stores.kind.
alter table public.stores drop constraint if exists stores_kind_check;
alter table public.stores add constraint stores_kind_check
  check (kind in ('bazouriya', 'roastery', 'restaurant', 'sweets', 'grocery', 'bakery', 'other'));

-- =====================================================================
-- القسم 8: 20261209120000_store_contacts.sql
-- =====================================================================
-- A phone number for each store, visible to administrators only (never to customers or drivers), so the admin
-- can call a store that has not answered an order. Kept in its own table because stores is readable by everyone.
create table public.store_contacts (
  store_id uuid primary key references public.stores(id) on delete cascade,
  phone text not null check (phone ~ '^\+?[0-9]{7,15}$'),
  updated_at timestamptz not null default now()
);
alter table public.store_contacts enable row level security;
create policy store_contacts_admin on public.store_contacts for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
revoke all on public.store_contacts from public, anon, authenticated;
grant select, insert, update, delete on public.store_contacts to authenticated;

-- =====================================================================
-- القسم 9: 20261209130000_store_owner_phone.sql
-- =====================================================================
-- The store owner's own phone number, so the administrators can call him. He sets it from his app; it is readable
-- by himself and by administrators only (store_owners rows are already private to them).
alter table public.store_owners add column phone text check (phone is null or phone ~ '^\+?[0-9]{7,15}$');

create function public.store_set_owner_phone(p_store_id uuid, p_phone text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
begin
  if v_phone is not null and v_phone !~ '^\+?[0-9]{7,15}$' then raise exception 'Invalid phone number'; end if;
  update public.store_owners set phone = v_phone where store_id = p_store_id and user_id = auth.uid();
  if not found then raise exception 'Store not found'; end if;
end;
$$;
revoke all on function public.store_set_owner_phone(uuid, text) from public, anon;
grant execute on function public.store_set_owner_phone(uuid, text) to authenticated;

-- =====================================================================
-- القسم 10: 20261209140000_store_order_history.sql
-- =====================================================================
-- Order history for the store owner: finished orders (delivered, settled, cancelled or rejected) of his own stores,
-- newest first, up to 90 days back, paged with p_before. Same columns as store_list_orders (no customer address/phone).
create function public.store_order_history(p_before timestamptz default null, p_limit integer default 60)
returns table(
  order_id uuid, store_id uuid, store_name text, request_text text, status text, store_status text,
  prep_minutes smallint, price_minor bigint, created_at timestamptz, driver_name text, driver_phone text
) language sql stable security definer set search_path = '' as $$
  select o.id, o.store_id, s.name, o.request_text, o.status, o.store_status, o.store_prep_minutes, o.store_price_minor, o.created_at,
         null::text, null::text
  from public.orders o
  join public.stores s on s.id = o.store_id
  where o.store_id is not null
    and o.delivery_quote_set_at is not null
    and (o.status in ('delivered', 'settled', 'cancelled') or o.store_status = 'rejected')
    and o.created_at > now() - interval '90 days'
    and (p_before is null or o.created_at < p_before)
    and exists (select 1 from public.store_owners so where so.store_id = o.store_id and so.user_id = auth.uid())
  order by o.created_at desc
  limit least(greatest(coalesce(p_limit, 60), 1), 100)
$$;
revoke all on function public.store_order_history(timestamptz, integer) from public, anon;
grant execute on function public.store_order_history(timestamptz, integer) to authenticated;
