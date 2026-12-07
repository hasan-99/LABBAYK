-- A new delivery offer is something a driver must answer within minutes, so it rings
-- on the urgent channel (max importance, long ring) even when the app is closed,
-- like a store's new order and the admin's new order already do.
create or replace function private.dispatch_expo_push_for_notification()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_messages jsonb;
  v_urgent boolean := new.event_type in ('store_order_new', 'store_unanswered', 'store_both_accepted', 'store_order_cancelled', 'no_driver_response', 'order_requested', 'offer_received');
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
