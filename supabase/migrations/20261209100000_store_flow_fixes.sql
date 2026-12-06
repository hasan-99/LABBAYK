-- Store orders: fixes found while walking the flows end to end.
--   1. create_store_order returns the existing order for a retried request (no duplicate, no false "store paused" error).
--   2. The owner is notified once, when the order is priced (also when no driver is online yet); a re-dispatch or an
--      already-answered order does not ring again.
--   3. The owner is told about a cancellation only if he could already see the order.
--   4. Unanswered-store reminders stop after 2 hours (the administrators handle it by phone by then).
--   5. A store order is not reported as a shopping delay while the store is still preparing it.

create or replace function public.create_store_order(
  p_store_id uuid, p_idempotency_key uuid, p_address_id uuid, p_request_text text,
  p_is_urgent boolean, p_loyalty_discount_tier_points integer
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store public.stores%rowtype; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  -- a retry of a request that already went through (the answer was lost on the way back)
  select id into v_id from public.orders where customer_id = auth.uid() and idempotency_key = p_idempotency_key and store_id = p_store_id;
  if v_id is not null then return v_id; end if;
  select * into v_store from public.stores where id = p_store_id and visible;
  if not found then raise exception 'Store is not available'; end if;
  if not exists (select 1 from public.store_owners where store_id = p_store_id) then raise exception 'Store is not available'; end if;
  if v_store.paused_until is not null and v_store.paused_until > now() then raise exception 'Store is not accepting orders'; end if;
  if not private.store_is_open(v_store.open_hour, v_store.close_hour) then raise exception 'Store is closed'; end if;
  v_id := private.create_customer_order(p_idempotency_key, p_address_id, p_request_text, p_is_urgent, p_loyalty_discount_tier_points);
  update public.orders set store_id = p_store_id, store_status = 'new' where id = v_id and store_id is null;
  return v_id;
end;
$$;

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
    -- The owner hears once, as soon as the order is priced (even if no driver is online yet), and never again for
    -- a re-dispatch or once the store has answered.
    if v_order.store_status = 'new' and v_order.status not in ('cancelled', 'delivered', 'settled') then
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select so.user_id, new.order_id, new.id, 'store_order_new', '🔔 طلب جديد من لَبّيك', 'وصل طلب #' || v_no || '. افتح التطبيق: حدد السعر ووقت التحضير ثم اقبل أو ارفض.'
      from public.store_owners so where so.store_id = v_order.store_id
        and not exists (select 1 from public.notifications n where n.order_id = new.order_id and n.recipient_id = so.user_id and n.event_type = 'store_order_new')
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    end if;
  elsif new.event_type = 'driver_accepted' then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select so.user_id, new.order_id, new.id, 'store_driver_assigned', 'سائق قبل الطلب', 'قبل السائق ' || coalesce(v_driver, '') || ' الطلب #' || v_no || '. اسمه ورقمه ظاهرين بالطلب.'
    from public.store_owners so where so.store_id = v_order.store_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select ur.user_id, new.order_id, new.id, case when v_both then 'store_both_accepted' else 'store_driver_assigned' end,
      case when v_both then '📞 المحل والسائق قبلوا الطلب' else 'سائق قبل طلب من محل' end,
      case when v_both then 'احكي مع ' || v_store || ' هلأ: الطلب #' || v_no || ' (السائق ' || coalesce(v_driver, '') || ').'
           else 'قبل ' || coalesce(v_driver, 'سائق') || ' الطلب #' || v_no || ' من ' || v_store || '. المحل لسا ما رد.' end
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

drop trigger zz_notify_store_order_event on public.order_events;
create trigger zz_notify_store_order_event after insert on public.order_events
  for each row when (new.event_type in ('delivery_quote_set', 'offers_dispatched', 'driver_accepted', 'store_accepted', 'store_rejected', 'store_ready', 'store_unanswered'))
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
    -- only if the owner could already see the order (it is visible once priced)
    if v_order.store_status in ('new', 'preparing', 'ready') and v_order.delivery_quote_set_at is not null then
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
    select o.id, greatest(5, floor(extract(epoch from (now() - o.delivery_quote_set_at)) / 60))::int as minutes
    from public.orders o
    where o.store_id is not null and o.store_status = 'new' and o.status not in ('cancelled', 'delivered', 'settled')
      and o.delivery_quote_set_at is not null and o.delivery_quote_set_at <= now() - interval '5 minutes'
      and o.delivery_quote_set_at > now() - interval '2 hours'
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

create or replace function private.flag_order_delay_alerts()
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_order record;
  v_event bigint;
  v_count integer := 0;
  v_body text;
begin
  for v_order in
    select o.id, o.driver_id, o.status,
      o.shopping_driver_alerted_at, o.shopping_admin_alerted_at,
      o.delivery_driver_alerted_at, o.delivery_admin_alerted_at,
      case when o.status = 'shopping' then
        -- a store order is not late while the store is still preparing it: count from when it should be ready
        greatest(e.shopping_started_at, case when o.store_id is not null and o.store_status = 'preparing' and o.store_responded_at is not null and o.store_prep_minutes is not null
          then o.store_responded_at + o.store_prep_minutes * interval '1 minute' end)
        else e.delivery_started_at end as stage_started_at
    from public.orders o
    cross join lateral (
      select
        max(oe.created_at) filter (where oe.event_type = 'shopping_started') as shopping_started_at,
        max(oe.created_at) filter (where oe.event_type = 'delivery_started') as delivery_started_at
      from public.order_events oe where oe.order_id = o.id
    ) e
    where o.driver_id is not null
      and (
        (o.status = 'shopping' and e.shopping_started_at is not null and greatest(e.shopping_started_at, case when o.store_id is not null and o.store_status = 'preparing' and o.store_responded_at is not null and o.store_prep_minutes is not null then o.store_responded_at + o.store_prep_minutes * interval '1 minute' end) <= now() - interval '30 minutes'
          and (o.shopping_driver_alerted_at is null or (o.shopping_admin_alerted_at is null and greatest(e.shopping_started_at, case when o.store_id is not null and o.store_status = 'preparing' and o.store_responded_at is not null and o.store_prep_minutes is not null then o.store_responded_at + o.store_prep_minutes * interval '1 minute' end) <= now() - interval '40 minutes')))
        or
        (o.status = 'delivering' and e.delivery_started_at is not null and e.delivery_started_at <= now() - interval '30 minutes'
          and (o.delivery_driver_alerted_at is null or (o.delivery_admin_alerted_at is null and e.delivery_started_at <= now() - interval '45 minutes')))
      )
    order by o.updated_at
    for update of o skip locked
  loop
    if v_order.status = 'shopping' then
      if v_order.shopping_driver_alerted_at is null and v_order.stage_started_at <= now() - interval '30 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_driver_shopping', jsonb_build_object('stage', 'shopping', 'threshold_minutes', 30))
          returning id into v_event;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' صارله أكثر من 30 دقيقة بالتسوّق. حدّث الحالة أو تواصل مع الإدارة.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          values (v_order.driver_id, v_order.id, v_event, 'order_delay_driver_shopping', 'تأخير في تنفيذ الطلب', v_body)
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set shopping_driver_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
      if v_order.shopping_admin_alerted_at is null and v_order.stage_started_at <= now() - interval '40 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_admin_shopping', jsonb_build_object('stage', 'shopping', 'threshold_minutes', 40))
          returning id into v_event;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' متأخر في التسوّق منذ أكثر من 40 دقيقة. افتح الطلب للمتابعة.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          select ur.user_id, v_order.id, v_event, 'order_delay_admin_shopping', 'طلب متأخر في التسوّق', v_body
          from public.user_roles ur where ur.role = 'super_admin'
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set shopping_admin_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
    elsif v_order.status = 'delivering' then
      if v_order.delivery_driver_alerted_at is null and v_order.stage_started_at <= now() - interval '30 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_driver_delivery', jsonb_build_object('stage', 'delivering', 'threshold_minutes', 30))
          returning id into v_event;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' صارله أكثر من 30 دقيقة بالطريق. حدّث حالته أو تواصل مع الإدارة.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          values (v_order.driver_id, v_order.id, v_event, 'order_delay_driver_delivery', 'تأخير في توصيل الطلب', v_body)
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set delivery_driver_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
      if v_order.delivery_admin_alerted_at is null and v_order.stage_started_at <= now() - interval '45 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_admin_delivery', jsonb_build_object('stage', 'delivering', 'threshold_minutes', 45))
          returning id into v_event;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' متأخر بالتوصيل منذ أكثر من 45 دقيقة. افتح الطلب للمتابعة.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          select ur.user_id, v_order.id, v_event, 'order_delay_admin_delivery', 'طلب متأخر بالتوصيل', v_body
          from public.user_roles ur where ur.role = 'super_admin'
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set delivery_admin_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
    end if;
  end loop;
  return v_count;
end;
$$;

