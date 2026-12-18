-- A shop item can carry an offer price: customers see the usual price crossed out and pay the offer price.
-- Clearing the offer price brings the usual price back. Only items that have a fixed price use it.
alter table public.store_items add column if not exists offer_price_minor integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'store_items_offer_price_minor_check' and conrelid = 'public.store_items'::regclass) then
    alter table public.store_items
      add constraint store_items_offer_price_minor_check
      check (offer_price_minor is null or offer_price_minor between 1 and 1000000000);
  end if;
end $$;

create index if not exists store_items_offer_price_idx on public.store_items (store_id) where offer_price_minor is not null;
