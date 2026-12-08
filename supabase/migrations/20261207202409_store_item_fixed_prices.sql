-- Optional fixed price for menu-style items (e.g. restaurant meals).
-- Null keeps the existing weight/amount flow used by groceries and bazouriyas.
alter table public.store_items
  add column if not exists fixed_price_minor integer;

alter table public.store_items
  add constraint store_items_fixed_price_minor_check
  check (fixed_price_minor is null or fixed_price_minor between 1 and 1000000000);
