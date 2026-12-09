-- The shop category is «لحمة» (meat), not the role «لحّام» (butcher).
alter table public.stores drop constraint if exists stores_kind_check;
update public.stores
set kind = 'meat'
where name = 'أبو عامر الديراني'
  and kind = 'butcher';

alter table public.stores add constraint stores_kind_check
  check (kind in ('bazouriya', 'roastery', 'restaurant', 'asroniyeh', 'accessories_gifts', 'bookstore', 'meat', 'sweets', 'grocery', 'bakery', 'other'));
