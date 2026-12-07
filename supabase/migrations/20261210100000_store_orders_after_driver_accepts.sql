-- Store orders reach the shop only after a driver has accepted them.
--   Before: the shop saw (and was notified of) an order as soon as the admin set the delivery fee, so it could prepare
--   goods for an order that never found a driver or was cancelled.
--   Now: orders.store_released_at is set the first time a driver is assigned. Everything the shop sees or hears
--   (its list, its history, the new-order notification, the unanswered reminders, cancellation notices) starts there.
--   A later driver change does not hide the order again: it stays visible, so a shop that already started is not left in the dark.
-- This file is a proposal to apply by hand; it has not been run against any live Supabase project.

alter table public.orders add column if not exists store_released_at timestamptz;

-- Nobody loses sight of an order they already had: everything the shop could see before (priced, or already answered
-- or driven) counts as released at the time it first became visible.
update public.orders
set store_released_at = coalesce(accepted_at, store_responded_at, delivery_quote_set_at, created_at)
where store_id is not null and store_released_at is null
  and (delivery_quote_set_at is not null or driver_id is not null or store_status <> 'new');

create or replace function private.release_store_order()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.store_id is not null and new.store_released_at is null and new.driver_id is not null then
    new.store_released_at := now();
  end if;
  -- a shop cannot move an order forward that was never released to it
  if new.store_id is not null and new.store_released_at is null
     and new.store_status is distinct from old.store_status and new.store_status in ('preparing', 'ready', 'picked') then
    raise exception 'Order is not released to the store yet';
  end if;
  return new;
end;
$$;
revoke all on function private.release_store_order() from public, anon, authenticated;
drop trigger if exists aa_release_store_order on public.orders;
create trigger aa_release_store_order before update on public.orders
  for each row execute function private.release_store_order();

create or replace function private.notify_store_order_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype; v_store text; v_no text; v_reason text; v_mins text; v_price text; v_priced text; v_both boolean; v_driver text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null then return new; end if;
  select name into v_store from public.stores where id = v_order.store_id;
  v_no := left(v_order.id::text, 6);
  v_mins := coalesce(new.details ->> 'prep_minutes', '');
  v_reason := nullif(btrim(coalesce(new.details ->> 'reason', '')), '');
  v_price := coalesce(new.details ->> 'price_minor', '');
  v_priced := case when v_price ~ '^[0-9]+$' and v_price <> '' then to_char(v_price::bigint, 'FM999,999,999') || ' ل.س' else '' end;
  v_both := v_order.driver_id is not null and v_order.store_status in ('preparing', 'ready', 'picked');
  select coalesce(nullif(btrim(display_name), ''), 'سائق') into v_driver from public.profiles where id = v_order.driver_id;

  if new.event_type in ('delivery_quote_set', 'offers_dispatched') then
    -- The shop is not told yet: a store order reaches it only once a driver has accepted (see store_released_at).
    null;
  elsif new.event_type in ('driver_accepted', 'driver_assigned') then
    -- accepted by the driver, or assigned directly by an administrator: either way the order is released to the shop
    if v_order.store_status = 'new' then
      -- first release of the order to the shop: it rings once, with the driver already known
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select so.user_id, new.order_id, new.id, 'store_order_new', '🔔 طلب جديد من لَبّيك',
        'وصل طلب #' || v_no || ' والسائق ' || coalesce(v_driver, '') || ' قبله. افتح التطبيق: حدد السعر ووقت التحضير ثم اقبل أو ارفض.'
      from public.store_owners so where so.store_id = v_order.store_id
        and not exists (select 1 from public.notifications n where n.order_id = new.order_id and n.recipient_id = so.user_id and n.event_type = 'store_order_new')
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    else
      -- the shop already knows the order: tell it the driver changed
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select so.user_id, new.order_id, new.id, 'store_driver_assigned', 'سائق قبل الطلب', 'قبل السائق ' || coalesce(v_driver, '') || ' الطلب #' || v_no || '. اسمه ورقمه ظاهرين بالطلب.'
      from public.store_owners so where so.store_id = v_order.store_id
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    end if;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select ur.user_id, new.order_id, new.id, case when v_both then 'store_both_accepted' else 'store_driver_assigned' end,
      case when v_both then '📞 المحل والسائق قبلوا الطلب' else 'سائق قبل طلب من محل' end,
      case when v_both then 'احكي مع ' || v_store || ' هلأ: الطلب #' || v_no || ' (السائق ' || coalesce(v_driver, '') || ').'
           else 'قبل ' || coalesce(v_driver, 'سائق') || ' الطلب #' || v_no || ' من ' || v_store || '. انبعت للمحل هلأ وبانتظار ردّه.' end
    from public.user_roles ur where ur.role = 'super_admin'
    on conflict (recipient_id, source_event_id) where source_event_id is not null
    do update set title = excluded.title, body = excluded.body, event_type = excluded.event_type;
  elsif new.event_type in ('store_accepted', 'store_rejected', 'store_ready') then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select t.rid, new.order_id, new.id, coalesce(t.etype, new.event_type), t.title, t.body
    from (
      select v_order.customer_id as rid, null::text as etype,
        case new.event_type when 'store_accepted' then 'المحل عم يجهّز طلبك' when 'store_rejected' then 'المحل اعتذر وانلغى طلبك' else 'طلبك جاهز' end as title,
        case new.event_type
          when 'store_accepted' then v_store || ' قبل طلبك وبيجهّزه خلال ' || v_mins || ' دقيقة. مشتريات المحل ' || v_priced || ' (بدون التوصيل).'
          when 'store_rejected' then 'اعتذر ' || v_store || ' عن طلبك وانلغى الطلب' || coalesce('. السبب: ' || v_reason, '') || '.'
          else 'جهّز ' || v_store || ' طلبك وصار جاهز للاستلام من السائق.' end as body
      union all
      select v_order.driver_id, null,
        case new.event_type when 'store_accepted' then 'المحل قبل الطلب' when 'store_rejected' then 'أُلغي الطلب' else 'الطلب جاهز للاستلام' end,
        case new.event_type
          when 'store_accepted' then v_store || ' بيجهّز الطلب #' || v_no || ' خلال ' || v_mins || ' دقيقة. المبلغ حسب فاتورة المحل: ' || v_priced || '.'
          when 'store_rejected' then 'اعتذر ' || v_store || ' عن الطلب #' || v_no || ' وانلغى. ما عاد مطلوب منك تنفيذه.'
          else 'الطلب #' || v_no || ' جاهز عند ' || v_store || '. المبلغ حسب فاتورة المحل: ' || v_priced || '.' end
      where v_order.driver_id is not null
      union all
      select ur.user_id,
        case when new.event_type = 'store_accepted' and v_both then 'store_both_accepted' end,
        case new.event_type when 'store_rejected' then 'محل رفض طلب وانلغى' when 'store_accepted' then case when v_both then '📞 المحل والسائق قبلوا الطلب' else 'محل قبل طلب' end else 'محل جهّز طلب' end,
        case new.event_type
          when 'store_rejected' then v_store || ' رفض الطلب #' || v_no || coalesce(': ' || v_reason, '') || '. انلغى الطلب والزبون اتبلّغ.'
          when 'store_accepted' then case when v_both then 'احكي مع ' || v_store || ' هلأ: الطلب #' || v_no || ' (السائق ' || coalesce(v_driver, '') || '). المبلغ ' || v_priced || '.'
            else v_store || ' قبل الطلب #' || v_no || ' (' || v_priced || '، ' || v_mins || ' دقيقة). لسا ما قبل سائق.' end
          else v_store || ' جهّز الطلب #' || v_no || '.' end
      from public.user_roles ur where ur.role = 'super_admin' and new.event_type in ('store_rejected', 'store_accepted')
    ) t
    where t.rid is not null and t.rid is distinct from new.actor_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null
    do update set title = excluded.title, body = excluded.body, event_type = excluded.event_type;
  elsif new.event_type = 'store_unanswered' then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select so.user_id, new.order_id, new.id, 'store_unanswered', '🔔 طلب بانتظار ردّك!', 'الطلب #' || v_no || ' لسا ما رديت عليه. افتح التطبيق: قبول أو رفض.'
    from public.store_owners so where so.store_id = v_order.store_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select ur.user_id, new.order_id, new.id, 'store_unanswered', '⚠️ محل ما رد على طلب',
      v_store || ' ما رد على الطلب #' || v_no || ' من ' || coalesce(new.details ->> 'minutes', '5') || ' دقيقة. اتصل فيه.'
    from public.user_roles ur where ur.role = 'super_admin'
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists zz_notify_store_order_event on public.order_events;
create trigger zz_notify_store_order_event after insert on public.order_events
  for each row when (new.event_type in ('delivery_quote_set', 'offers_dispatched', 'driver_accepted', 'driver_assigned', 'store_accepted', 'store_rejected', 'store_ready', 'store_unanswered'))
  execute function private.notify_store_order_event();


create or replace function private.notify_store_order_extras()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_store text; v_no text; v_reason text; v_text text; v_added text; v_total text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null then return new; end if;
  select name into v_store from public.stores where id = v_order.store_id;
  v_no := left(v_order.id::text, 6);
  if new.event_type in ('customer_cancelled', 'admin_cancelled') then
    -- only if the owner could already see the order (it is visible once a driver accepted)
    if v_order.store_status in ('new', 'preparing', 'ready') and v_order.store_released_at is not null then
      v_reason := nullif(btrim(coalesce(new.details ->> 'reason', '')), '');
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select so.user_id, new.order_id, new.id, 'store_order_cancelled', '❌ انلغى الطلب #' || v_no,
        case new.event_type when 'customer_cancelled' then 'الزبون ألغى الطلب' else 'الإدارة ألغت الطلب' end || '. وقّف تجهيزو' || coalesce('. السبب: ' || left(v_reason, 120), '') || '.'
      from public.store_owners so where so.store_id = v_order.store_id
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    end if;
  elsif new.event_type = 'store_item_added' then
    v_text := coalesce(new.details ->> 'text', '');
    v_added := to_char(coalesce((new.details ->> 'price_minor')::bigint, 0), 'FM999,999,999');
    v_total := to_char(coalesce((new.details ->> 'total_minor')::bigint, 0), 'FM999,999,999');
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select t.rid, new.order_id, new.id, 'store_item_added', 'المحل أضاف شي لطلبك',
      v_store || ' أضاف «' || v_text || '» (' || v_added || ' ل.س) للطلب #' || v_no || '. مشتريات المحل صارت ' || v_total || ' ل.س.'
    from (
      select v_order.customer_id as rid
      union select v_order.driver_id where v_order.driver_id is not null
      union select ur.user_id from public.user_roles ur where ur.role = 'super_admin'
    ) t
    where t.rid is not null and t.rid is distinct from new.actor_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null
    do update set title = excluded.title, body = excluded.body, event_type = excluded.event_type;
  end if;
  return new;
end;
$$;

create or replace function private.nag_unanswered_store_orders()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_order record; v_count integer := 0;
begin
  for v_order in
    select o.id, greatest(5, floor(extract(epoch from (now() - o.store_released_at)) / 60))::int as minutes
    from public.orders o
    where o.store_id is not null and o.store_status = 'new' and o.status not in ('cancelled', 'delivered', 'settled')
      and o.store_released_at is not null and o.store_released_at <= now() - interval '5 minutes'
      and o.store_released_at > now() - interval '2 hours'
      and (o.store_last_nag_at is null or o.store_last_nag_at <= now() - interval '2 minutes')
    for update of o skip locked
  loop
    update public.orders set store_last_nag_at = now() where id = v_order.id;
    insert into public.order_events(order_id, event_type, details) values (v_order.id, 'store_unanswered', jsonb_build_object('minutes', v_order.minutes));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create or replace function public.store_list_orders()
returns table(
  order_id uuid, store_id uuid, store_name text, request_text text, status text, store_status text,
  prep_minutes smallint, price_minor bigint, created_at timestamptz, driver_name text, driver_phone text
) language sql stable security definer set search_path = '' as $$
  select o.id, o.store_id, s.name, o.request_text, o.status, o.store_status, o.store_prep_minutes, o.store_price_minor, o.created_at,
         case when o.driver_id is not null then coalesce(nullif(trim(p.display_name), ''), 'السائق') end,
         case when o.driver_id is not null then dp.phone_e164 end
  from public.orders o
  join public.stores s on s.id = o.store_id
  left join public.profiles p on p.id = o.driver_id
  left join public.driver_profiles dp on dp.user_id = o.driver_id
  where o.store_id is not null
    and o.store_released_at is not null
    and o.created_at > now() - interval '3 days'
    and exists (select 1 from public.store_owners so where so.store_id = o.store_id and so.user_id = auth.uid())
  order by o.created_at desc
  limit 60
$$;
revoke all on function public.store_list_orders() from public, anon;
grant execute on function public.store_list_orders() to authenticated;

create or replace function public.store_order_history(p_before timestamptz default null, p_limit integer default 60)
returns table(
  order_id uuid, store_id uuid, store_name text, request_text text, status text, store_status text,
  prep_minutes smallint, price_minor bigint, created_at timestamptz, driver_name text, driver_phone text
) language sql stable security definer set search_path = '' as $$
  select o.id, o.store_id, s.name, o.request_text, o.status, o.store_status, o.store_prep_minutes, o.store_price_minor, coalesce(picked.created_at, o.created_at),
         null::text, null::text
  from public.orders o
  join public.stores s on s.id = o.store_id
  left join lateral (
    select e.created_at from public.order_events e
    where e.order_id = o.id and e.event_type = 'store_picked'
    order by e.created_at desc limit 1
  ) picked on true
  where o.store_id is not null
    and o.store_released_at is not null
    and (o.status in ('purchased', 'delivering', 'delivered', 'settled', 'cancelled') or o.store_status in ('picked', 'rejected'))
    and coalesce(picked.created_at, o.created_at) > now() - interval '90 days'
    and (p_before is null or coalesce(picked.created_at, o.created_at) < p_before)
    and exists (select 1 from public.store_owners so where so.store_id = o.store_id and so.user_id = auth.uid())
  order by coalesce(picked.created_at, o.created_at) desc
  limit least(greatest(coalesce(p_limit, 60), 1), 100)
$$;
revoke all on function public.store_order_history(timestamptz, integer) from public, anon;
grant execute on function public.store_order_history(timestamptz, integer) to authenticated;

-- Once the driver has picked the order up and paid, the shop is told nothing:
-- for the shop the order simply becomes "done" in its history. The customer and
-- the admins are still notified.
create or replace function private.notify_store_order_picked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_store_name text;
  v_no text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null or v_order.store_status <> 'picked' then return new; end if;

  select s.name into v_store_name from public.stores s where s.id = v_order.store_id;
  v_no := left(v_order.id::text, 6);

  insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
  select target.recipient_id, new.order_id, new.id, target.event_type, target.title, target.body
  from (
    select v_order.customer_id as recipient_id, 'store_picked'::text as event_type,
      'السائق استلم طلبك'::text as title,
      'استلم السائق طلبك من ' || coalesce(v_store_name, 'المحل') || '، وعم يوصله لعندك.'::text as body
    union
    select ur.user_id, 'store_picked_admin', 'السائق استلم طلب محل',
      'استلم السائق الطلب #' || v_no || ' من ' || coalesce(v_store_name, 'المحل') || '.'
    from public.user_roles ur where ur.role = 'super_admin'
  ) target
  where target.recipient_id is not null
  on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  return new;
end;
$$;
revoke all on function private.notify_store_order_picked() from public, anon, authenticated;
