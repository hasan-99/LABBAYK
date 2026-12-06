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
