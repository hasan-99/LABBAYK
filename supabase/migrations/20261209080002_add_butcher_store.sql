-- Add a dedicated butcher category and seed Abu Amer Al-Deirani hidden by default.
alter table public.stores drop constraint if exists stores_kind_check;
alter table public.stores add constraint stores_kind_check
  check (kind in ('bazouriya', 'roastery', 'restaurant', 'asroniyeh', 'accessories_gifts', 'bookstore', 'butcher', 'sweets', 'grocery', 'bakery', 'other'));

insert into public.stores (name, kind, area, open_hour, close_hour, visible, sort_order)
select
  'أبو عامر الديراني',
  'butcher',
  'المنطقة غير محددة',
  9,
  22,
  false,
  coalesce((select max(sort_order) + 1 from public.stores), 0)
where not exists (select 1 from public.stores where name in ('أبو عامر الديراني', 'ابو عامر الديراني'));
