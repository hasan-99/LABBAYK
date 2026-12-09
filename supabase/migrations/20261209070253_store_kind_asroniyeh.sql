-- Give «عصرونية» its own store kind; it uses the fixed-price menu flow.
alter table public.stores drop constraint if exists stores_kind_check;
alter table public.stores add constraint stores_kind_check
  check (kind in ('bazouriya', 'roastery', 'restaurant', 'asroniyeh', 'sweets', 'grocery', 'bakery', 'other'));

update public.stores
set kind = 'asroniyeh'
where name = 'عصرونية العمري'
  and kind = 'other';
