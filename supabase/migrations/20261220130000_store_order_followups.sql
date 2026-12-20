-- Follow-up reminders for orders of shops whose owner accepts orders. Until now each of these rang once:
--   a. the shop refused the order and the administration has not decided yet
--      -> the administrators' phones ring again every 3 minutes;
--   b. the preparation time the shop promised is over and «الطلب جاهز» was not pressed
--      -> the shop's owners ring every 3 minutes; the administrators are told once when it is 10 minutes late;
--   c. the shop accepted, and no driver has taken the order (after the first 3-minute alert)
--      -> the administrators ring again every 3 minutes.
-- Every reminder stops by itself when the order moves on, and after one hour at the latest.
-- They reuse event and notification types that exist already (no other trigger reacts to them), with
-- details.reminder set so the order's timeline can label them as reminders.

alter table public.orders add column if not exists store_reject_nag_at timestamptz;
alter table public.orders add column if not exists store_prep_nag_at timestamptz;
alter table public.orders add column if not exists store_prep_admin_alerted_at timestamptz;
alter table public.orders add column if not exists store_no_driver_nag_at timestamptz;

create or replace function private.nag_store_order_followups()
returns integer language plpgsql security definer set search_path = '' as $$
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
    select o.id, o.store_id, o.store_prep_minutes, o.store_prep_admin_alerted_at,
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
    if v_order.store_prep_admin_alerted_at is null and v_late >= 10 then
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
        select ur.user_id, v_order.id, v_event, 'store_unanswered_admin', '🔔 المحل تأخر بتجهيز الطلب',
          v_order.store_name || ' قال الطلب #' || v_no || ' بيجهز خلال ' || v_order.store_prep_minutes || ' دقيقة، وصار متأخر ' || v_late || ' دقيقة وما كبس «الطلب جاهز». تواصل معو.'
        from public.user_roles ur where ur.role = 'super_admin'
        on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
      update public.orders set store_prep_nag_at = now(), store_prep_admin_alerted_at = now() where id = v_order.id;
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
revoke all on function private.nag_store_order_followups() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('nag-store-followups');
exception when others then null;
end;
$$;
do $$
begin
  perform cron.schedule('nag-store-followups', '* * * * *', 'select private.nag_store_order_followups()');
exception when others then
  raise notice 'pg_cron is not available: the follow-up reminders are not scheduled';
end;
$$;
