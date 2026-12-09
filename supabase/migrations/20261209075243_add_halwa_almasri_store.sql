-- Add Halawiyat Al-Masri as a hidden sweets shop until its owner is linked.
insert into public.stores (name, kind, area, open_hour, close_hour, visible, sort_order)
select
  'حلويات المصري',
  'sweets',
  'المنطقة غير محددة',
  9,
  22,
  false,
  coalesce((select max(sort_order) + 1 from public.stores), 0)
where not exists (select 1 from public.stores where name = 'حلويات المصري');
