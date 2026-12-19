-- A late delivery, for the administrators:
--   * 30 minutes on the road: a reminder to call the driver, with the driver's name (the driver gets
--     his own reminder at the same moment, as before);
--   * 45 minutes: the alert rings like a new order and says to talk to the driver now.
-- Each is sent once per order. Nothing changes for shopping delays or for customers.

begin;

-- ---------------------------------------------------------------- 1. the two alerts
CREATE OR REPLACE FUNCTION private.flag_order_delay_alerts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order record;
  v_event bigint;
  v_count integer := 0;
  v_body text;
  v_driver text;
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
    where o.driver_id is not null and o.status in ('shopping','delivering')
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
        -- the administrators too: a reminder to call the driver, by name
        select coalesce(nullif(btrim(p.display_name), ''), 'السائق') into v_driver from public.profiles p where p.id = v_order.driver_id;
        v_body := coalesce(v_driver, 'السائق') || ' صرلو 30 دقيقة بالطريق بالطلب #' || left(v_order.id::text, 6) || '. دق عليه شوف شو صار معو.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          select ur.user_id, v_order.id, v_event, 'order_delay_admin_delivery_reminder', 'تأخير بالتوصيل: دق عالسائق', v_body
          from public.user_roles ur where ur.role = 'super_admin'
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set delivery_driver_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
      if v_order.delivery_admin_alerted_at is null and v_order.stage_started_at <= now() - interval '45 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_admin_delivery', jsonb_build_object('stage', 'delivering', 'threshold_minutes', 45))
          returning id into v_event;
        select coalesce(nullif(btrim(p.display_name), ''), 'السائق') into v_driver from public.profiles p where p.id = v_order.driver_id;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' مع ' || coalesce(v_driver, 'السائق') || ' تجاوز 45 دقيقة بالطريق. احكي معو فوراً واعرف ليش التأخير.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          select ur.user_id, v_order.id, v_event, 'order_delay_admin_delivery', '🚨 طلب متأخر 45 دقيقة', v_body
          from public.user_roles ur where ur.role = 'super_admin'
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set delivery_admin_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
    end if;
  end loop;
  return v_count;
end;
$function$
;

revoke all on function private.flag_order_delay_alerts() from public, anon, authenticated;

-- ---------------------------------------------------------------- 2. the 45-minute alert rings
create or replace function private.dispatch_expo_push_for_notification()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_messages jsonb;
  v_urgent boolean := new.event_type in ('store_order_new', 'store_unanswered', 'store_both_accepted', 'store_order_cancelled', 'no_driver_response', 'order_requested', 'offer_received', 'order_waiting_price', 'order_delay_admin_delivery');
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
      'data', jsonb_build_object('notificationId', new.id::text, 'orderId', new.order_id::text, 'eventType', new.event_type)
    )),
    '[]'::jsonb
  )
  into v_messages
  from (select expo_push_token from public.push_tokens where user_id = new.recipient_id order by updated_at desc limit 20) as devices;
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

commit;
