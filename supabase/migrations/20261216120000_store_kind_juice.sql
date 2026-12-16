-- New store kind: juice (عصائر: juice, fruit cocktails, fruit salad). Juice shops sell at fixed prices per
-- cup like restaurants, so the app treats them as a fixed menu: an item shows to customers once it has a price.
-- Also moves «عصائر أبو عدي» (added as «غير ذلك») to the new kind and gives it a starter menu of 5 items
-- without prices: the admin or the shop owner sets each price from the app.
alter table public.stores drop constraint if exists stores_kind_check;
alter table public.stores add constraint stores_kind_check
  check (kind in ('bazouriya', 'roastery', 'restaurant', 'asroniyeh', 'accessories_gifts', 'bookstore', 'butcher', 'sweets', 'grocery', 'bakery', 'cleaning', 'juice', 'other'));

do $$
declare
  v_ids uuid[];
  v_store uuid;
begin
  -- the store's name as typed (أ or ا, extra spaces); only touch it when exactly one store matches
  select array_agg(id) into v_ids
  from public.stores
  where regexp_replace(translate(btrim(name), 'أإآ', 'ااا'), '\s+', ' ', 'g') like '%عصائر ابو عدي%';
  if coalesce(array_length(v_ids, 1), 0) <> 1 then
    raise notice 'store «عصائر أبو عدي»: % matches, nothing changed', coalesce(array_length(v_ids, 1), 0);
    return;
  end if;
  v_store := v_ids[1];

  update public.stores
  set kind = 'juice',
      tags = case when coalesce(array_length(tags, 1), 0) = 0 then array['عصائر', 'كوكتيل']::text[] else tags end,
      updated_at = now()
  where id = v_store and kind in ('other', 'juice');

  insert into public.store_items (store_id, category, name, unit, description, emoji, sort_order)
  select v_store, x.category, x.name, x.unit, null, x.emoji, x.sort_order
  from (values
    ('عصائر طبيعية', 'عصير برتقال', 'كاسة', '🍊', 1),
    ('عصائر طبيعية', 'ليمون ونعنع', 'كاسة', '🍋', 2),
    ('عصائر طبيعية', 'موز وحليب', 'كاسة', '🍌', 3),
    ('كوكتيل وسلطة فواكه', 'كوكتيل فواكه', 'كاسة', '🍹', 4),
    ('كوكتيل وسلطة فواكه', 'سلطة فواكه', 'علبة', '🍓', 5)
  ) as x(category, name, unit, emoji, sort_order)
  where not exists (select 1 from public.store_items i where i.store_id = v_store and i.name = x.name);
end;
$$;
