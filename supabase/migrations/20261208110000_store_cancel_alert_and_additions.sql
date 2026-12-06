-- Store orders: (1) the owner is told when the customer or an administrator cancels an order he is working on;
-- (2) the owner can add an item (with its price) to an order he accepted. The line is appended to the order
-- text, the store price goes up by that amount, and the customer, the driver and the administrators are told
-- (the apps read both from the order, so every screen shows the new total).

create function public.store_add_order_item(p_order_id uuid, p_text text, p_price_minor bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_text text := btrim(coalesce(p_text, '')); v_line text; v_total bigint;
begin
  if char_length(v_text) not between 2 and 60 then raise exception 'Invalid item text'; end if;
  if p_price_minor is null or p_price_minor not between 1 and 10000000 then raise exception 'Invalid price'; end if;
  select * into v_order from public.orders where id = p_order_id and store_id is not null for update;
  if not found or not private.is_store_owner(v_order.store_id) then raise exception 'Order not found'; end if;
  if v_order.status in ('cancelled', 'delivered', 'settled', 'purchased', 'delivering', 'disputed') then raise exception 'Order is closed'; end if;
  if v_order.store_status not in ('preparing', 'ready') or v_order.store_price_minor is null then raise exception 'Order is not being prepared'; end if;
  if v_order.purchase_amount_minor is not null then raise exception 'Purchase already recorded'; end if;
  v_total := v_order.store_price_minor + p_price_minor;
  if v_total > 100000000 then raise exception 'Invalid price'; end if;
  v_line := E'\n➕ من المحل: ' || v_text || ' (' || to_char(p_price_minor, 'FM999,999,999') || ' ل.س)';
  if char_length(v_order.request_text) + char_length(v_line) > 4000 then raise exception 'Order text is too long'; end if;
  update public.orders set request_text = request_text || v_line, store_price_minor = v_total where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, auth.uid(), 'store_item_added', jsonb_build_object('text', v_text, 'price_minor', p_price_minor, 'total_minor', v_total));
end;
$$;
revoke all on function public.store_add_order_item(uuid, text, bigint) from public, anon;
grant execute on function public.store_add_order_item(uuid, text, bigint) to authenticated;

create function private.notify_store_order_extras()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_order public.orders%rowtype; v_store text; v_no text; v_reason text; v_text text; v_added text; v_total text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null then return new; end if;
  select name into v_store from public.stores where id = v_order.store_id;
  v_no := left(v_order.id::text, 6);
  if new.event_type in ('customer_cancelled', 'admin_cancelled') then
    if v_order.store_status in ('new', 'preparing', 'ready') then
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
revoke all on function private.notify_store_order_extras() from public, anon, authenticated;
create trigger zz_notify_store_order_extras after insert on public.order_events
  for each row when (new.event_type in ('customer_cancelled', 'admin_cancelled', 'store_item_added'))
  execute function private.notify_store_order_extras();

-- the cancellation alert rings like the other urgent ones
create or replace function private.dispatch_expo_push_for_notification()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_messages jsonb;
  v_urgent boolean := new.event_type in ('store_order_new', 'store_unanswered', 'store_both_accepted', 'store_order_cancelled', 'no_driver_response', 'order_requested');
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
