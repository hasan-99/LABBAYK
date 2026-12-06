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
