-- New store kind: roastery (محمصة). Additive: widens the allowed kinds of public.stores.kind.
alter table public.stores drop constraint if exists stores_kind_check;
alter table public.stores add constraint stores_kind_check
  check (kind in ('bazouriya', 'roastery', 'restaurant', 'sweets', 'grocery', 'bakery', 'other'));
