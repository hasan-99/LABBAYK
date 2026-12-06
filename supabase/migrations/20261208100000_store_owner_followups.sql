-- Store orders, follow-up rules agreed after the first version:
--   * the owner prices an order when accepting it (no price, no acceptance); marking it ready needs no price;
--   * a rejection cancels the whole order for everyone, with the reason, and reaches the customer, the
--     driver(s) and every administrator;
--   * administrators hear at once when the store accepted and when a driver accepted, and the moment both
--     have (so they call the store);
--   * a store that has not answered 5 minutes after the order was dispatched keeps alerting the owner and
--     every administrator every 2 minutes until it answers;
--   * push notifications use stronger Android channels (urgent ones ring).

alter table public.orders
  add column store_reject_reason text,
  add column store_last_nag_at timestamptz;
grant select (store_reject_reason) on public.orders to authenticated;

-- ---------------------------------------------------------------- accept (with price) / reject (cancels)
drop function public.store_respond_order(uuid, boolean, smallint, text);
create function public.store_respond_order(p_order_id uuid, p_accept boolean, p_prep_minutes smallint default null, p_reason text default null, p_price_minor bigint default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_reason text; v_drivers uuid[]; v_event bigint;
begin
  select * into v_order from public.orders where id = p_order_id and store_id is not null for update;
  if not found or not private.is_store_owner(v_order.store_id) then raise exception 'Order not found'; end if;
  if v_order.status in ('cancelled', 'delivered', 'settled') then raise exception 'Order is closed'; end if;
  if v_order.store_status is distinct from 'new' then raise exception 'Order was already answered'; end if;
  if p_accept then
    if p_prep_minutes is null or p_prep_minutes not between 5 and 180 then raise exception 'Preparation time is required'; end if;
    if p_price_minor is null or p_price_minor not between 1 and 100000000 then raise exception 'Invalid price'; end if;
    update public.orders set store_status = 'preparing', store_prep_minutes = p_prep_minutes, store_price_minor = p_price_minor, store_responded_at = now() where id = p_order_id;
    insert into public.order_events(order_id, actor_id, event_type, details)
      values (p_order_id, auth.uid(), 'store_accepted', jsonb_build_object('prep_minutes', p_prep_minutes, 'price_minor', p_price_minor));
  else
    v_reason := left(coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'ما قدر المحل يجهّز الطلب'), 120);
    select coalesce(array_agg(distinct d), '{}') into v_drivers from (
      select driver_id as d from public.order_offers where order_id = p_order_id and status in ('pending', 'accepted')
      union select v_order.driver_id where v_order.driver_id is not null
    ) x where d is not null;
    -- the event first: its notifications still see the assigned driver
    insert into public.order_events(order_id, actor_id, event_type, details)
      values (p_order_id, auth.uid(), 'store_rejected', jsonb_build_object('reason', v_reason, 'previous_status', v_order.status))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select d, p_order_id, v_event, 'store_rejected', 'أُلغي الطلب', 'اعتذر المحل عن الطلب وانلغى. ما عاد مطلوب منك تنفيذه.' from unnest(v_drivers) d
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.order_offers set status = 'revoked', responded_at = coalesce(responded_at, now()) where order_id = p_order_id and status in ('pending', 'accepted');
    update public.orders set status = 'cancelled', driver_id = null, purchase_amount_minor = null, purchase_approved_at = null,
      store_status = 'rejected', store_reject_reason = v_reason, store_responded_at = now() where id = p_order_id;
  end if;
end;
$$;
revoke all on function public.store_respond_order(uuid, boolean, smallint, text, bigint) from public, anon;
grant execute on function public.store_respond_order(uuid, boolean, smallint, text, bigint) to authenticated;

-- ---------------------------------------------------------------- ready: no price any more
drop function public.store_mark_order_ready(uuid, bigint);
create function public.store_mark_order_ready(p_order_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id and store_id is not null for update;
  if not found or not private.is_store_owner(v_order.store_id) then raise exception 'Order not found'; end if;
  if v_order.status in ('cancelled', 'delivered', 'settled') then raise exception 'Order is closed'; end if;
  if v_order.store_status is distinct from 'preparing' then raise exception 'Order is not being prepared'; end if;
  update public.orders set store_status = 'ready', store_ready_at = now() where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, auth.uid(), 'store_ready', jsonb_build_object('price_minor', v_order.store_price_minor));
end;
$$;
revoke all on function public.store_mark_order_ready(uuid) from public, anon;
grant execute on function public.store_mark_order_ready(uuid) to authenticated;

-- ---------------------------------------------------------------- driver guard: the store must have priced the order
create or replace function private.record_order_purchase(p_order_id uuid,p_purchase_amount_minor bigint)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid:=auth.uid(); v_order public.orders%rowtype;
begin
  if p_purchase_amount_minor is null or p_purchase_amount_minor not between 0 and 100000000 then raise exception 'Invalid purchase amount'; end if;
  select * into v_order from public.orders where id=p_order_id and driver_id=v_actor for update;
  if not found then raise exception 'Assigned order not found'; end if;
  if not exists (select 1 from public.driver_profiles where user_id=v_actor and review_status='approved') then raise exception 'Approved driver required'; end if;
  if v_order.status <> 'shopping' then raise exception 'Order is not being shopped'; end if;
  if v_order.store_id is not null then
    if v_order.store_price_minor is null then raise exception 'Store has not priced the order'; end if;
    if p_purchase_amount_minor <> v_order.store_price_minor then raise exception 'Amount must match the store invoice'; end if;
  end if;
  update public.orders set purchase_amount_minor=p_purchase_amount_minor,purchased_at=null,purchase_approved_at=now() where id=p_order_id;
  insert into public.order_events(order_id,actor_id,event_type,details)
  values (p_order_id,v_actor,'purchase_amount_proposed_within_budget',
    jsonb_build_object('purchase_amount_minor',p_purchase_amount_minor,'budget_ceiling_minor',v_order.budget_ceiling_minor));
  return 'shopping';
end;
$$;

-- ---------------------------------------------------------------- notifications
drop trigger zz_notify_store_order_event on public.order_events;
drop trigger order_event_notification on public.order_events;
create trigger order_event_notification after insert on public.order_events
  for each row when (new.event_type not in (
    'no_driver_response', 'customer_wait_notice',
    'order_delay_driver_shopping', 'order_delay_admin_shopping',
    'order_delay_driver_delivery', 'order_delay_admin_delivery',
    'store_unanswered'
  ))
  execute function private.notify_order_event();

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

  if new.event_type = 'offers_dispatched' then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select so.user_id, new.order_id, new.id, 'store_order_new', '🔔 طلب جديد من لَبّيك', 'وصل طلب #' || v_no || '. افتح التطبيق: حدد السعر ووقت التحضير ثم اقبل أو ارفض.'
    from public.store_owners so where so.store_id = v_order.store_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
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
revoke all on function private.notify_store_order_event() from public, anon, authenticated;
create trigger zz_notify_store_order_event after insert on public.order_events
  for each row when (new.event_type in ('offers_dispatched', 'driver_accepted', 'store_accepted', 'store_rejected', 'store_ready', 'store_unanswered'))
  execute function private.notify_store_order_event();

-- ---------------------------------------------------------------- the store has not answered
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
create function public.nag_unanswered_store_orders()
returns integer language sql security invoker set search_path = '' as $$ select private.nag_unanswered_store_orders(); $$;
revoke all on function private.nag_unanswered_store_orders() from public, anon;
revoke all on function public.nag_unanswered_store_orders() from public, anon;
grant execute on function private.nag_unanswered_store_orders() to authenticated;
grant execute on function public.nag_unanswered_store_orders() to authenticated;
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('nag-unanswered-store-orders', '* * * * *', 'select private.nag_unanswered_store_orders()');
exception when others then
  raise notice 'pg_cron is not available (%); the apps call nag_unanswered_store_orders() instead', sqlerrm;
end;
$$;

-- ---------------------------------------------------------------- stronger push channels
-- Urgent events ring on a dedicated max-importance channel; everything else uses the (now max-importance)
-- general channel. Devices without the new channels fall back to the app's default channel.
create or replace function private.dispatch_expo_push_for_notification()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_messages jsonb;
  v_urgent boolean := new.event_type in ('store_order_new', 'store_unanswered', 'store_both_accepted', 'no_driver_response', 'order_requested');
begin
  select coalesce(
    jsonb_agg(jsonb_build_object(
      'to', devices.expo_push_token,
      'title', new.title,
      'body', new.body,
      'sound', case when v_urgent then 'order_ring.wav' else 'default' end,
      'priority', 'high',
      'ttl', case when v_urgent then 3600 else 1800 end,
      'channelId', case when v_urgent then 'urgent_ring' else 'order_alerts' end,
      'interruptionLevel', case when v_urgent then 'time-sensitive' else 'active' end,
      'data', jsonb_build_object(
        'notificationId', new.id::text,
        'orderId', new.order_id::text,
        'eventType', new.event_type
      )
    )),
    '[]'::jsonb
  )
  into v_messages
  from (
    select expo_push_token from public.push_tokens where user_id = new.recipient_id order by updated_at desc limit 20
  ) as devices;
  if jsonb_array_length(v_messages) = 0 then return new; end if;
  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    body := v_messages,
    headers := '{"Content-Type":"application/json","Accept":"application/json"}'::jsonb,
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  raise warning 'Push dispatch failed for notification %: %', new.id, sqlerrm;
  return new;
end;
$$;
