-- Display the store category with the correct Arabic spelling «لحّام».
alter table public.stores drop constraint if exists stores_kind_check;
update public.stores
set kind = 'butcher'
where name = 'أبو عامر الديراني'
  and kind = 'meat';
alter table public.stores add constraint stores_kind_check
  check (kind in ('bazouriya', 'roastery', 'restaurant', 'asroniyeh', 'accessories_gifts', 'bookstore', 'butcher', 'sweets', 'grocery', 'bakery', 'other'));
