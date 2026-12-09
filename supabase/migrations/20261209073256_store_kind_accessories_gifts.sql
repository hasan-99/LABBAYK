-- Add a dedicated category for accessories and gift shops, then seed Al-Khatib hidden by default.
alter table public.stores drop constraint if exists stores_kind_check;
alter table public.stores add constraint stores_kind_check
  check (kind in ('bazouriya', 'roastery', 'restaurant', 'asroniyeh', 'accessories_gifts', 'sweets', 'grocery', 'bakery', 'other'));

insert into public.stores (name, kind, area, open_hour, close_hour, tags, icon, visible, sort_order)
select
  'الخطيب',
  'accessories_gifts',
  'المنطقة غير محددة',
  9,
  22,
  array['إكسسوارات', 'هدايا'],
  'storefront',
  false,
  coalesce((select max(sort_order) + 1 from public.stores), 0)
where not exists (select 1 from public.stores where name = 'الخطيب');
