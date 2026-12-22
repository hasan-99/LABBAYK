-- A shop that does not answer an order: the administrators were told once, 5 minutes in. Now they are
-- rung after 3 minutes and again every 3 minutes, for as long as the order waits on the shop (up to an hour).
-- The shop owner's own ring every minute is unchanged. Only this function changes.

create or replace function private.nag_store_orders()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_order record; v_event bigint; v_count integer := 0; v_minutes integer; v_no text;
begin
  -- a. the shop has not answered: ring its owners again every minute; the administrators are rung after
  --    3 minutes and again every 3 minutes until the shop answers or the administration decides
  for v_order in
    select o.id, o.store_id, o.store_sent_at, o.store_admin_alerted_at, coalesce(s.name, 'المحل') as store_name
    from public.orders o left join public.stores s on s.id = o.store_id
    where o.store_status = 'new' and o.status = 'quoted' and o.driver_id is null and o.store_id is not null
      and o.store_sent_at is not null and o.store_sent_at > now() - interval '60 minutes'
      and coalesce(o.store_last_nag_at, o.store_sent_at) <= now() - interval '55 seconds'
    order by o.store_sent_at
    for update of o skip locked
  loop
    v_minutes := greatest(1, floor(extract(epoch from now() - v_order.store_sent_at) / 60)::integer);
    v_no := left(v_order.id::text, 6);
    insert into public.order_events(order_id, event_type, details)
      values (v_order.id, 'store_unanswered', jsonb_build_object('store_id', v_order.store_id, 'minutes', v_minutes))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select m.user_id, v_order.id, v_event, 'store_unanswered', '🔔 طلب ناطر ردّك',
        'الطلب #' || v_no || ' ناطر ردّك من ' || v_minutes || ' دقيقة. اقبلو أو ارفضو.'
      from public.store_managers m where m.store_id = v_order.store_id
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    if v_order.store_sent_at <= now() - interval '3 minutes'
      and (v_order.store_admin_alerted_at is null or v_order.store_admin_alerted_at <= now() - interval '175 seconds') then
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
        select ur.user_id, v_order.id, v_event, 'store_unanswered_admin', '🔔 المحل ما رد عالطلب',
          v_order.store_name || ' ما رد عالطلب #' || v_no || ' من ' || v_minutes || case when v_minutes between 3 and 10 then ' دقايق' else ' دقيقة' end || '. تواصل معو، أو اقبل الطلب عنو.'
        from public.user_roles ur where ur.role = 'super_admin'
        on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
      update public.orders set store_admin_alerted_at = now(), store_last_nag_at = now() where id = v_order.id;
    else
      update public.orders set store_last_nag_at = now() where id = v_order.id;
    end if;
    v_count := v_count + 1;
  end loop;

  -- b. the shop accepted but no driver took the order for 3 minutes: ring the drivers again, tell the administrators
  for v_order in
    select o.id, coalesce(s.name, 'المحل') as store_name
    from public.orders o left join public.stores s on s.id = o.store_id
    where o.store_status in ('preparing', 'ready') and o.status = 'searching' and o.driver_id is null
      and o.store_responded_at is not null and o.store_responded_at <= now() - interval '3 minutes'
      and o.store_responded_at > now() - interval '60 minutes'
      and o.store_no_driver_alerted_at is null
      -- an order waiting on the one driver the administration picked is handled in (c)
      and not (o.store_driver_offered_at is not null and exists (
        select 1 from public.order_offers oo where oo.order_id = o.id and oo.driver_id = o.store_driver_id
          and oo.status = 'pending' and oo.expires_at > now()))
    for update of o skip locked
  loop
    v_no := left(v_order.id::text, 6);
    insert into public.order_events(order_id, event_type, details)
      values (v_order.id, 'no_driver_response', jsonb_build_object('reason', 'store_order_three_minutes'))
      returning id into v_event;
    -- drivers who already have the offer: a second ring, and more time to answer
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select oo.driver_id, v_order.id, v_event, 'offer_received', '🔔 طلب لسا بلا سائق',
        'الطلب من ' || v_order.store_name || ' لسا ناطر سائق. افتح العروض واقبلو.'
      from public.order_offers oo where oo.order_id = v_order.id and oo.status = 'pending' and oo.expires_at > now()
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.order_offers set expires_at = now() + interval '10 minutes'
      where order_id = v_order.id and status = 'pending' and expires_at > now();
    -- drivers who came online since, or whose offer ran out (a driver who said no is left alone)
    insert into public.order_offers(order_id, driver_id, expires_at)
      select v_order.id, dp.user_id, now() + interval '10 minutes'
      from public.driver_profiles dp
      join public.user_roles ur on ur.user_id = dp.user_id and ur.role = 'driver'
      where dp.review_status = 'approved' and dp.is_online
        and (select count(b.id) from public.orders b where b.driver_id = dp.user_id
              and b.status in ('accepted','assigned','shopping','awaiting_approval','purchased','delivering')) < 2
      on conflict (order_id, driver_id) do update set status = 'pending', expires_at = excluded.expires_at, created_at = now(), responded_at = null
        where public.order_offers.status = 'expired'
          or (public.order_offers.status = 'pending' and public.order_offers.expires_at <= now());
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, v_order.id, v_event, 'no_driver_response', 'طلب محل ما حدا قبلو',
        'ما حدا من السائقين قبل الطلب #' || v_no || ' من ' || v_order.store_name || ' من 3 دقايق. رنّينا عليهن مرة تانية. أسندو لسائق إذا لزم.'
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.orders set store_no_driver_alerted_at = now() where id = v_order.id;
    v_count := v_count + 1;
  end loop;

  -- c. the offer is with the one driver the administration picked and he has not accepted:
  --    after 3 minutes the administration is told and he is rung again; 3 minutes later he is rung once more.
  --    The order stays his alone: the administration decides whether to give it to someone else.
  for v_order in
    select o.id, o.store_driver_id, coalesce(o.store_driver_rings, 0) as rings, coalesce(s.name, 'المحل') as store_name,
      coalesce(nullif(btrim(p.display_name), ''), 'السائق') as driver_name
    from public.orders o left join public.stores s on s.id = o.store_id left join public.profiles p on p.id = o.store_driver_id
    where o.store_status in ('preparing', 'ready') and o.status = 'searching' and o.driver_id is null
      and o.store_driver_id is not null and o.store_driver_offered_at is not null
      and o.store_driver_offered_at > now() - interval '60 minutes'
      and coalesce(o.store_driver_rings, 0) < 2
      and ((coalesce(o.store_driver_rings, 0) = 0 and o.store_driver_offered_at <= now() - interval '3 minutes')
        or (coalesce(o.store_driver_rings, 0) > 0 and o.store_driver_rung_at <= now() - interval '175 seconds'))
      and exists (select 1 from public.order_offers oo where oo.order_id = o.id and oo.driver_id = o.store_driver_id
        and oo.status = 'pending' and oo.expires_at > now())
    for update of o skip locked
  loop
    v_no := left(v_order.id::text, 6);
    insert into public.order_events(order_id, event_type, details)
      values (v_order.id, 'no_driver_response', jsonb_build_object('reason', 'chosen_driver_no_answer', 'driver_id', v_order.store_driver_id, 'ring', v_order.rings + 1))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      values (v_order.store_driver_id, v_order.id, v_event, 'offer_received', '🔔 طلب لسا بلا سائق',
        'الطلب من ' || v_order.store_name || ' لسا ناطر سائق. افتح العروض واقبلو.')
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.order_offers set expires_at = now() + interval '10 minutes'
      where order_id = v_order.id and driver_id = v_order.store_driver_id and status = 'pending' and expires_at > now();
    if v_order.rings = 0 then
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
        select ur.user_id, v_order.id, v_event, 'no_driver_response', '🔔 السائق ما قبل الطلب',
          v_order.driver_name || ' ما قبل الطلب #' || v_no || ' من ' || v_order.store_name || ' من 3 دقايق. رنّينا عليه مرة تانية. اتصل فيه أو أسند الطلب لغيرو.'
        from public.user_roles ur where ur.role = 'super_admin'
        on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    end if;
    update public.orders set store_driver_rings = v_order.rings + 1, store_driver_rung_at = now(),
      store_no_driver_alerted_at = coalesce(store_no_driver_alerted_at, now())
      where id = v_order.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function private.nag_store_orders() from public, anon, authenticated;
