-- Reminders every three minutes, so nothing waits unseen when a push arrives late.
--
--   1. A priced order with no driver (an ordinary order, or one from a shop that does not answer orders itself):
--      after 3 minutes the drivers who hold the offer are rung again (the one chosen driver, or all of them) and the
--      administrators are told; the drivers are rung once more 3 minutes later, the administrators every 3 minutes
--      for an hour. An order priced while no driver was online reminds the administrators the same way.
--      (It used to be one notice to the administrators after 15 minutes, or after 5 when nobody was online.)
--   2. A shop that is late with the preparation: the administrators are told when the promised time is over and
--      once more 3 minutes later (it used to be once, 10 minutes late). The shop itself is still rung every 3 minutes.
--   3. A late delivery: the 30-minute notice now rings, for the driver and for the administrators
--      (the 45-minute one already did).
--
-- Nothing here is sent to a customer.

alter table public.orders
  add column if not exists no_driver_nag_at timestamptz,
  add column if not exists no_driver_nag_count integer not null default 0,
  add column if not exists store_prep_admin_rings integer not null default 0;

create or replace function private.nag_orders_without_driver() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_order record; v_event bigint; v_count integer := 0; v_minutes integer; v_no text;
  v_waiting integer; v_driver text; v_body text;
begin
  -- a. sent to drivers and nobody accepted
  for v_order in
    select o.id, o.delivery_quote_set_at, s.name as store_name,
      case when o.no_driver_nag_at is null or o.no_driver_nag_at < o.delivery_quote_set_at then 0 else o.no_driver_nag_count end as rings
    from public.orders o left join public.stores s on s.id = o.store_id
    where o.status = 'searching' and o.driver_id is null and o.store_status is null
      and o.delivery_quote_set_at is not null
      and o.delivery_quote_set_at <= now() - interval '3 minutes'
      and o.delivery_quote_set_at > now() - interval '60 minutes'
      and (o.no_driver_nag_at is null or o.no_driver_nag_at < o.delivery_quote_set_at or o.no_driver_nag_at <= now() - interval '175 seconds')
    order by o.delivery_quote_set_at
    for update of o skip locked
  loop
    v_minutes := greatest(3, floor(extract(epoch from now() - v_order.delivery_quote_set_at) / 60)::integer);
    v_no := left(v_order.id::text, 6);
    insert into public.order_events(order_id, event_type, details)
      values (v_order.id, 'no_driver_response', jsonb_build_object('reason', 'three_minute_reminder', 'minutes', v_minutes, 'ring', v_order.rings + 1))
      returning id into v_event;
    select count(*), max(coalesce(nullif(btrim(p.display_name), ''), 'السائق')) into v_waiting, v_driver
      from public.order_offers oo left join public.profiles p on p.id = oo.driver_id
      where oo.order_id = v_order.id and oo.status = 'pending' and oo.expires_at > now();
    -- the drivers who hold the offer: a second ring after 3 minutes and a third after 6, and more time to answer
    if v_order.rings < 2 and v_waiting > 0 then
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
        select oo.driver_id, v_order.id, v_event, 'offer_received', '🔔 طلب لسا بلا سائق',
          case when v_order.store_name is not null then 'الطلب من ' || v_order.store_name else 'في طلب' end || ' لسا ناطر سائق. افتح العروض واقبلو.'
        from public.order_offers oo where oo.order_id = v_order.id and oo.status = 'pending' and oo.expires_at > now()
        on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
      update public.order_offers set expires_at = now() + interval '10 minutes'
        where order_id = v_order.id and status = 'pending' and expires_at > now();
    end if;
    v_body := 'الطلب #' || v_no || case when v_order.store_name is not null then ' من ' || v_order.store_name else '' end
      || ' صرلو ' || v_minutes || case when v_minutes between 3 and 10 then ' دقايق' else ' دقيقة' end || ' بلا سائق. '
      || case when v_waiting = 0 then 'وما في سائق عندو العرض هلق. أعد إرساله أو أسندو لسائق.'
              when v_waiting = 1 then 'العرض عند ' || v_driver || ' وما قبلو'
                || case when v_order.rings < 2 then '، ورنّينا عليه مرة تانية' else '' end || '. اتصل فيه أو أسند الطلب لغيرو.'
              else 'ما حدا من السائقين قبلو'
                || case when v_order.rings < 2 then '، ورنّينا عليهن مرة تانية' else '' end || '. أعد الإرسال أو أسندو لسائق.' end;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, v_order.id, v_event, 'no_driver_response', '🔔 طلب لسا بلا سائق', v_body
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    -- no_response_alerted_at: the older single notice after 15 minutes is not sent on top of these
    update public.orders set no_driver_nag_at = now(), no_driver_nag_count = v_order.rings + 1, no_response_alerted_at = now()
      where id = v_order.id;
    v_count := v_count + 1;
  end loop;

  -- b. priced while no driver was online, so it was sent to nobody
  for v_order in
    select o.id, o.delivery_quote_set_at, s.name as store_name
    from public.orders o left join public.stores s on s.id = o.store_id
    where o.status = 'quoted' and o.driver_id is null and o.store_status is null
      and o.delivery_quote_set_at is not null
      and o.delivery_quote_set_at <= now() - interval '3 minutes'
      and o.delivery_quote_set_at > now() - interval '60 minutes'
      and (o.no_driver_nag_at is null or o.no_driver_nag_at < o.delivery_quote_set_at or o.no_driver_nag_at <= now() - interval '175 seconds')
    order by o.delivery_quote_set_at
    for update of o skip locked
  loop
    v_minutes := greatest(3, floor(extract(epoch from now() - v_order.delivery_quote_set_at) / 60)::integer);
    v_no := left(v_order.id::text, 6);
    insert into public.order_events(order_id, event_type, details)
      values (v_order.id, 'no_driver_response', jsonb_build_object('reason', 'no_driver_online', 'minutes', v_minutes))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, v_order.id, v_event, 'no_driver_response', '🔔 طلب مسعّر ما انبعت لحدا',
        'الطلب #' || v_no || case when v_order.store_name is not null then ' من ' || v_order.store_name else '' end
          || ' مسعّر من ' || v_minutes || case when v_minutes between 3 and 10 then ' دقايق' else ' دقيقة' end || ' وما انبعت لأي سائق لأنو ما كان في سائق متصل. أرسله أو أسندو لسائق.'
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.orders set no_driver_nag_at = now(), no_driver_nag_count = 0, no_response_alerted_at = now() where id = v_order.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function private.nag_orders_without_driver() from public, anon, authenticated;

-- The shop is late: the administrators at once and once more 3 minutes later (was once, 10 minutes late).
create or replace function private.nag_store_order_followups()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare v_order record; v_event bigint; v_count integer := 0; v_minutes integer; v_late integer; v_no text;
begin
  -- a. refused by the shop, waiting for the administration's decision
  for v_order in
    select o.id, o.store_responded_at, coalesce(s.name, 'المحل') as store_name
    from public.orders o left join public.stores s on s.id = o.store_id
    where o.store_status = 'rejected' and o.status = 'quoted' and o.driver_id is null and o.store_id is not null
      and o.store_responded_at is not null and o.store_responded_at > now() - interval '60 minutes'
      and coalesce(o.store_reject_nag_at, o.store_responded_at) <= now() - interval '175 seconds'
    order by o.store_responded_at
    for update of o skip locked
  loop
    v_minutes := greatest(1, floor(extract(epoch from now() - v_order.store_responded_at) / 60)::integer);
    v_no := left(v_order.id::text, 6);
    insert into public.order_events(order_id, event_type, details)
      values (v_order.id, 'store_rejected', jsonb_build_object('reminder', 'rejected_waiting', 'minutes', v_minutes))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, v_order.id, v_event, 'store_rejected_admin', '🔔 طلب مرفوض ناطر قرارك',
        v_order.store_name || ' رفض الطلب #' || v_no || ' من ' || v_minutes || ' دقيقة ولسا ما تقرر شي. افتح الطلب: كمّلو كطلب عادي أو الغيه.'
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.orders set store_reject_nag_at = now() where id = v_order.id;
    v_count := v_count + 1;
  end loop;

  -- b. the promised preparation time is over and the shop has not pressed «الطلب جاهز»
  for v_order in
    select o.id, o.store_id, o.store_prep_minutes,
      case when o.store_prep_admin_alerted_at is null then 0 else o.store_prep_admin_rings end as admin_rings,
      o.store_responded_at + make_interval(mins => o.store_prep_minutes::integer) as due_at,
      coalesce(s.name, 'المحل') as store_name
    from public.orders o left join public.stores s on s.id = o.store_id
    where o.store_status = 'preparing' and o.status in ('searching', 'accepted', 'assigned', 'shopping') and o.store_id is not null
      and o.store_responded_at is not null and o.store_prep_minutes is not null
      and o.store_responded_at + make_interval(mins => o.store_prep_minutes::integer) <= now()
      and o.store_responded_at + make_interval(mins => o.store_prep_minutes::integer) > now() - interval '60 minutes'
      and (o.store_prep_nag_at is null or o.store_prep_nag_at <= now() - interval '175 seconds')
    order by o.store_responded_at
    for update of o skip locked
  loop
    v_late := floor(extract(epoch from now() - v_order.due_at) / 60)::integer;
    v_no := left(v_order.id::text, 6);
    insert into public.order_events(order_id, event_type, details)
      values (v_order.id, 'store_unanswered', jsonb_build_object('reminder', 'prep_overdue', 'store_id', v_order.store_id, 'minutes', v_late))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select m.user_id, v_order.id, v_event, 'store_unanswered', '🔔 خلص وقت التحضير',
        'الطلب #' || v_no || ': خلص وقت التحضير (' || v_order.store_prep_minutes || ' دقيقة). إذا صار جاهز اكبس «الطلب جاهز».'
      from public.store_managers m where m.store_id = v_order.store_id
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    if v_order.admin_rings < 2 then
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
        select ur.user_id, v_order.id, v_event, 'store_unanswered_admin',
          case when v_order.admin_rings = 0 then '🔔 المحل تأخر بتجهيز الطلب' else '🔔 المحل لسا ما جهّز الطلب' end,
          v_order.store_name || ' قال الطلب #' || v_no || ' بيجهز خلال ' || v_order.store_prep_minutes || ' دقيقة'
            || case when v_late > 0 then '، وصار متأخر ' || v_late || case when v_late between 3 and 10 then ' دقايق' else ' دقيقة' end else '، وخلص الوقت' end
            || ' وما كبس «الطلب جاهز». تواصل معو.'
        from public.user_roles ur where ur.role = 'super_admin'
        on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
      update public.orders set store_prep_nag_at = now(), store_prep_admin_alerted_at = coalesce(store_prep_admin_alerted_at, now()),
        store_prep_admin_rings = v_order.admin_rings + 1 where id = v_order.id;
    else
      update public.orders set store_prep_nag_at = now() where id = v_order.id;
    end if;
    v_count := v_count + 1;
  end loop;

  -- c. accepted by the shop and still no driver, after the first alert
  for v_order in
    select o.id, o.store_status, o.store_responded_at, coalesce(s.name, 'المحل') as store_name
    from public.orders o left join public.stores s on s.id = o.store_id
    where o.store_status in ('preparing', 'ready') and o.status = 'searching' and o.driver_id is null and o.store_id is not null
      and o.store_no_driver_alerted_at is not null
      and o.store_responded_at is not null and o.store_responded_at > now() - interval '60 minutes'
      and coalesce(o.store_no_driver_nag_at, o.store_no_driver_alerted_at) <= now() - interval '175 seconds'
    order by o.store_responded_at
    for update of o skip locked
  loop
    v_minutes := greatest(1, floor(extract(epoch from now() - v_order.store_responded_at) / 60)::integer);
    v_no := left(v_order.id::text, 6);
    insert into public.order_events(order_id, event_type, details)
      values (v_order.id, 'no_driver_response', jsonb_build_object('reason', 'store_order_still_waiting', 'minutes', v_minutes))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, v_order.id, v_event, 'no_driver_response', '🔔 طلب محل لسا بلا سائق',
        'الطلب #' || v_no || ' من ' || v_order.store_name || ' صرلو ' || v_minutes || ' دقيقة بلا سائق'
          || case when v_order.store_status = 'ready' then '، والطلب جاهز عند المحل' else '' end
          || '. أعد الإرسال أو أسندو لسائق.'
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.orders set store_no_driver_nag_at = now() where id = v_order.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- The same push as before; two more notices ring.
create or replace function private.dispatch_expo_push_for_notification()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_messages jsonb;
  v_urgent boolean := new.event_type in ('store_order_new', 'store_unanswered', 'store_both_accepted', 'store_order_cancelled', 'no_driver_response', 'order_requested', 'offer_received', 'order_waiting_price', 'order_delay_admin_delivery', 'order_transferred_to_you', 'store_rejected_admin', 'store_unanswered_admin',
    -- a late delivery rings at 30 minutes too, for the driver and for the administrators
    'order_delay_driver_delivery', 'order_delay_admin_delivery_reminder');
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

do $$
begin
  perform cron.schedule('nag-orders-without-driver', '* * * * *', 'select private.nag_orders_without_driver()');
exception when others then
  raise notice 'pg_cron is not available: the no-driver reminders are not scheduled';
end;
$$;
