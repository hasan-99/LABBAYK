-- =====================================================================
-- لَبّيك: الليرة الجديدة · الملف c من 3 (نصوص الإشعارات)
-- =====================================================================
-- نسخة للصق في Supabase > SQL Editor؛ المصدر الحقيقي:
-- supabase/migrations/20261226100000_new_pound_in_texts.sql
-- بيغيّر بس الكلام يلي بتكتبه قاعدة البيانات (إشعارات طلبات المحلات والسطر يلي بيضيفه المحل):
-- «115,000 ل.س» بتصير «1,150 ل.س جديدة». ما بيغيّر أي رقم مخزّن. آمن يتشغّل أكتر من مرة.
-- ما في نجمات بالملف (النسخ واللصق بيحذفها).

-- The Syrian pound lost two zeros, and the app now shows and takes every amount in new pounds.
--
-- Nothing stored changes. Every amount column (the ones named _minor) is counted in hundredths of a pound, and
-- one hundredth is exactly one pound of the money used before: 15,000 stored is 150 pounds.
--
-- This file only changes the words the database itself writes: the notifications of a shop order and the line a shop
-- adds to an order. They said «115,000 ل.س»; they now say «1,150 ل.س جديدة», like the app.
--
-- Safe to run more than once. No table is rewritten.

-- 1. The one function that turns a stored amount into words.
create or replace function private.store_money(p_minor bigint)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.btrim(pg_catalog.to_char(
           coalesce(p_minor, 0) / 100.0,
           case when coalesce(p_minor, 0) % 100 = 0 then 'FM999,999,999,990' else 'FM999,999,999,990.00' end))
         || ' ل.س جديدة'
$$;

-- 2. The few places that wrote an amount without that function now use it. Each one is changed where it stands,
--    so whatever else those functions do stays exactly as it is in this database. A function whose text is different
--    here is left alone and named in a notice.
do $$
declare
  r record;
  v_def text;
begin
  for r in
    select pg_catalog.to_regprocedure(t.fn) as fn, t.fn as fn_name, t.old_text, t.new_text
    from (values
      ('private.notify_store_order_event()',
       $a$to_char(v_price::bigint, 'FM999,999,999') || ' ل.س' else '' end;$a$,
       $a$private.store_money(v_price::bigint) else '' end;$a$),
      ('private.notify_store_order_extras()',
       $a$v_added := to_char(coalesce((new.details ->> 'price_minor')::bigint, 0), 'FM999,999,999');$a$,
       $a$v_added := private.store_money(coalesce((new.details ->> 'price_minor')::bigint, 0));$a$),
      ('private.notify_store_order_extras()',
       $a$v_total := to_char(coalesce((new.details ->> 'total_minor')::bigint, 0), 'FM999,999,999');$a$,
       $a$v_total := private.store_money(coalesce((new.details ->> 'total_minor')::bigint, 0));$a$),
      ('private.notify_store_order_extras()',
       $a$|| v_added || ' ل.س) للطلب #' || v_no || '. مشتريات المحل صارت ' || v_total || ' ل.س.'$a$,
       $a$|| v_added || ') للطلب #' || v_no || '. مشتريات المحل صارت ' || v_total || '.'$a$),
      ('public.admin_transfer_order_to_driver(uuid,uuid)',
       $a$pg_catalog.to_char(v_order.purchase_amount_minor, 'FM999,999,999') || ' ل.س' end;$a$,
       $a$private.store_money(v_order.purchase_amount_minor) end;$a$),
      ('public.store_add_order_item(uuid,text,bigint)',
       $a$|| ' (' || to_char(p_price_minor, 'FM999,999,999') || ' ل.س)';$a$,
       $a$|| ' (' || private.store_money(p_price_minor) || ')';$a$)
    ) as t(fn, old_text, new_text)
  loop
    if r.fn is null then
      raise notice 'new pound texts: % is not in this database, nothing to change there', r.fn_name;
      continue;
    end if;
    v_def := pg_catalog.pg_get_functiondef(r.fn);
    if position(r.old_text in v_def) = 0 then
      if position(r.new_text in v_def) = 0 then
        raise notice 'new pound texts: % was left as it is (its text is different here)', r.fn_name;
      end if;
      continue;
    end if;
    execute replace(v_def, r.old_text, r.new_text);
  end loop;
end $$;

-- فحص (للقراءة فقط): لازم يطلع  1,150 ل.س جديدة  و  0
select private.store_money(115000) as should_say_1150,
       (select count(1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public','private')
          and p.proname in ('notify_store_order_event','notify_store_order_extras','admin_transfer_order_to_driver','store_add_order_item')
          and p.prosrc like '%FM999,999,999'')%') as old_texts_left;
