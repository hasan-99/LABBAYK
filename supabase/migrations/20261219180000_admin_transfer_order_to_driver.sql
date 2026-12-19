-- The administrator can move an order that is in a driver's hands to another driver. The order keeps its
-- stage, its amounts and its timers; only the driver changes. The cash settlement and the company commission
-- are written at delivery for the driver on the order at that moment, so the order counts for the driver who
-- delivers it. The application moves no money between the two drivers: when the first driver already paid
-- for the items, both are told in their notification that the amount is handed over by hand.
-- The customer gets no notification. Safe to run more than once.

begin;

-- ---------------------------------------------------------------- 1. the transfer
create or replace function public.admin_transfer_order_to_driver(p_order_id uuid, p_driver_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
  v_old uuid;
  v_old_name text;
  v_new_name text;
  v_event bigint;
  v_code text;
  v_paid text;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_order_id is null or p_driver_id is null then raise exception 'Order and driver are required'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.driver_id is null
    or v_order.status not in ('accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering') then
    raise exception 'Order cannot be transferred';
  end if;
  if v_order.driver_id = p_driver_id then raise exception 'Order is already with this driver'; end if;
  if not exists (
    select 1 from public.driver_profiles dp
    join public.user_roles ur on ur.user_id = dp.user_id and ur.role = 'driver'
    where dp.user_id = p_driver_id and dp.review_status = 'approved'
  ) then raise exception 'Approved driver required'; end if;

  v_old := v_order.driver_id;
  select coalesce(nullif(pg_catalog.btrim(display_name), ''), 'سائق') into v_old_name from public.profiles where id = v_old;
  select coalesce(nullif(pg_catalog.btrim(display_name), ''), 'سائق') into v_new_name from public.profiles where id = p_driver_id;
  v_old_name := coalesce(v_old_name, 'سائق');
  v_new_name := coalesce(v_new_name, 'سائق');
  v_code := '#' || pg_catalog.left(p_order_id::text, 6);
  v_paid := case when v_order.purchase_amount_minor is not null
    then pg_catalog.to_char(v_order.purchase_amount_minor, 'FM999,999,999') || ' ل.س' end;

  update public.orders set driver_id = p_driver_id where id = p_order_id;

  -- The first driver's offer is closed; the new driver holds the order as if he had accepted it.
  update public.order_offers set status = 'revoked', responded_at = coalesce(responded_at, now())
    where order_id = p_order_id and driver_id = v_old and status in ('pending', 'accepted');
  insert into public.order_offers(order_id, driver_id, status, expires_at, responded_at)
    values (p_order_id, p_driver_id, 'accepted', now(), now())
    on conflict (order_id, driver_id) do update set status = 'accepted', responded_at = now();

  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_actor, 'order_driver_transferred', jsonb_build_object(
      'from_driver', v_old, 'to_driver', p_driver_id, 'status', v_order.status,
      'purchase_amount_minor', v_order.purchase_amount_minor))
    returning id into v_event;

  insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
  values
    (p_driver_id, p_order_id, v_event, 'order_transferred_to_you', '🔔 طلب محوّل إلك',
      pg_catalog.left('الإدارة حوّلت إلك الطلب ' || v_code || ' من السائق ' || v_old_name || '. '
        || case when v_paid is not null
          then 'الأغراض مشتراية: استلمها منو وأعطيه ' || v_paid || ' حقها باليد، وكمّل الطلب.'
          else 'افتح طلباتك وكمّلو من المرحلة يلي واقف عندها.' end, 300)),
    (v_old, p_order_id, v_event, 'order_transferred_away', 'تحوّل الطلب لسائق تاني',
      pg_catalog.left('الإدارة حوّلت الطلب ' || v_code || ' للسائق ' || v_new_name || ' وانشال من طلباتك.'
        || case when v_paid is not null
          then ' سلّمو الأغراض وخود منو ' || v_paid || ' يلي دفعتها.'
          else '' end, 300))
  on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;

  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
    values (v_actor, 'transfer_order_driver', 'order', p_order_id::text, 'تحويل الطلب لسائق تاني',
      jsonb_build_object('driver_id', v_old, 'status', v_order.status),
      jsonb_build_object('driver_id', p_driver_id, 'status', v_order.status));

  return 'transferred';
end;
$$;

revoke all on function public.admin_transfer_order_to_driver(uuid, uuid) from public, anon;
grant execute on function public.admin_transfer_order_to_driver(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------- 2. no general «تحديث على الطلب» for a transfer
-- The general order notification would tell the customer «في تحديث جديد» with nothing to see. The transfer
-- writes its own two notifications above, so its event is added to the list the general trigger skips.
-- The list is taken from the trigger as it is in this database, so nothing already skipped is lost.
do $$
declare
  v_def text;
  v_new text;
begin
  select pg_catalog.pg_get_triggerdef(t.oid) into v_def
  from pg_catalog.pg_trigger t
  where t.tgrelid = 'public.order_events'::regclass and t.tgname = 'order_event_notification' and not t.tgisinternal;
  if v_def is null then raise exception 'Trigger order_event_notification not found'; end if;
  if v_def like '%''order_driver_transferred''%' then return; end if;
  v_new := pg_catalog.replace(v_def, '<> ALL (ARRAY[', '<> ALL (ARRAY[''order_driver_transferred''::text, ');
  if v_new = v_def then raise exception 'Trigger order_event_notification has an unexpected condition'; end if;
  drop trigger order_event_notification on public.order_events;
  execute v_new;
end $$;

-- ---------------------------------------------------------------- 3. the new driver's phone rings
create or replace function private.dispatch_expo_push_for_notification()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_messages jsonb;
  v_urgent boolean := new.event_type in ('store_order_new', 'store_unanswered', 'store_both_accepted', 'store_order_cancelled', 'no_driver_response', 'order_requested', 'offer_received', 'order_waiting_price', 'order_delay_admin_delivery', 'order_transferred_to_you');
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
revoke all on function private.dispatch_expo_push_for_notification() from public, anon, authenticated;

commit;
