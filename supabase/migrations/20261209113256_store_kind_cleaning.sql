-- Give cleaning-supply stores a dedicated public category and correct Al-Wisam's card.
alter table public.stores drop constraint if exists stores_kind_check;
alter table public.stores add constraint stores_kind_check
  check (kind in ('bazouriya', 'roastery', 'restaurant', 'asroniyeh', 'accessories_gifts', 'bookstore', 'butcher', 'sweets', 'grocery', 'bakery', 'cleaning', 'other'));

update public.stores
set kind = 'cleaning',
    tags = array['منظفات']::text[]
where name = 'الوسام للمنظفات'
  and kind = 'other';
