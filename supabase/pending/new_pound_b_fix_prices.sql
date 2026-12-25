-- =====================================================================
-- لَبّيك: الليرة الجديدة · الملف b من 3 (تصليح أسعار الأصناف)
-- =====================================================================
-- شغّل الملف a أول وراجع القائمة. هاد الملف بيضيف صفرين لكل صنف سعره المخزّن أقل من 2500
-- (300 بتصير 30000، يعني 300 ليرة جديدة)، وسعر العرض تبعه كمان.
-- بيشتغل مرة واحدة بس: إذا انعاد ما بيغيّر شي.
-- ما بيلمس الطلبات ولا الفواتير ولا أي جدول تاني.
-- ما في نجمات بالملف (النسخ واللصق بيحذفها).
do $$
declare
  -- أسماء المحلات يلي أسعارها مكتوبة صح بالليرة القديمة وما بدنا نلمسها، مثال: array['اسم المحل', 'محل تاني']
  v_skip_stores text[] := array[]::text[];
  v_done integer;
begin
  if exists (select 1 from public.app_settings where key = 'new_pound_item_prices_fixed') then
    raise notice 'done before, nothing changed';
    return;
  end if;
  update public.store_items i
  set fixed_price_minor = (i.fixed_price_minor::text || '00')::integer,
      offer_price_minor = case when i.offer_price_minor is null then null
                               else (i.offer_price_minor::text || '00')::integer end
  where i.fixed_price_minor is not null and i.fixed_price_minor < 2500
    and not exists (select 1 from public.stores s where s.id = i.store_id and s.name = any (v_skip_stores));
  get diagnostics v_done = row_count;
  insert into public.app_settings (key, value) values ('new_pound_item_prices_fixed', v_done::text);
end $$;

-- كم صنف تصلّح
select value as items_fixed from public.app_settings where key = 'new_pound_item_prices_fixed';
