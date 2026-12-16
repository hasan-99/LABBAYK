-- Alerts for an order that was priced but sent to nobody (no driver online at the time).
-- Before: admin_price_and_dispatch_order saved the fee, found no online driver and left the order as 'quoted';
-- the alerts only looked at 'searching' orders, so the order waited without anybody being told.
-- Now:
--   1. flag_unanswered_orders (runs every minute) tells the administrators about a 'quoted' order with no driver
--      5 minutes after it was priced, once per pricing (the same no_driver_response alert as an unanswered order).
--   2. When an approved driver comes online while such orders are waiting, the administrators are told right away,
--      so they can send them. At most once every 10 minutes, however often drivers switch on and off.
-- Nothing is sent automatically to drivers: sending stays the administrator's decision.
-- Safe to run more than once.

create or replace function private.flag_unanswered_orders()
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_order record; v_event bigint; v_count integer := 0;
begin
  for v_order in
    select o.id from public.orders o
    where o.status = 'searching' and o.driver_id is null and o.delivery_quote_set_at is not null
      and o.delivery_quote_set_at <= now() - interval '15 minutes'
      and (o.no_response_alerted_at is null or o.no_response_alerted_at < o.delivery_quote_set_at)
      and not exists (select 1 from public.order_offers oo where oo.order_id = o.id and oo.status = 'pending' and oo.expires_at > now())
    for update of o skip locked
  loop
    insert into public.order_events(order_id, event_type) values (v_order.id, 'no_driver_response') returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, v_order.id, v_event, 'no_driver_response', 'طلب ما حدا رد عليه',
        'ما حدا من السائقين رد على الطلب #' || left(v_order.id::text, 8) || '. أعد إرساله للكل أو أسنده لسائق.'
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.orders set no_response_alerted_at = now() where id = v_order.id;
    v_count := v_count + 1;
  end loop;

  for v_order in
    select o.id, o.customer_id from public.orders o
    where o.status = 'searching' and o.driver_id is null and o.customer_id is not null and o.delivery_quote_set_at is not null
      and o.delivery_quote_set_at <= now() - interval '15 minutes'
      and (o.customer_wait_alerted_at is null or o.customer_wait_alerted_at < o.delivery_quote_set_at)
    for update of o skip locked
  loop
    insert into public.order_events(order_id, event_type) values (v_order.id, 'customer_wait_notice') returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      values (v_order.customer_id, v_order.id, v_event, 'customer_wait_notice', 'لسا عم ندور على سائق',
        'ما لقينا سائق لطلبك لهلأ. فيك تنتظر شوي أو تلغي الطلب من صفحة طلباتي.')
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.orders set customer_wait_alerted_at = now() where id = v_order.id;
  end loop;
  -- Priced but sent to nobody, because no driver was online at the time: tell the administrators once, after 5 minutes.
  for v_order in
    select o.id from public.orders o
    where o.status = 'quoted' and o.driver_id is null and o.delivery_quote_set_at is not null
      and o.delivery_quote_set_at <= now() - interval '5 minutes'
      and (o.no_response_alerted_at is null or o.no_response_alerted_at < o.delivery_quote_set_at)
    for update of o skip locked
  loop
    insert into public.order_events(order_id, event_type, details)
      values (v_order.id, 'no_driver_response', jsonb_build_object('reason', 'no_driver_online'))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, v_order.id, v_event, 'no_driver_response', 'طلب مسعّر ما انبعت لحدا',
        'الطلب #' || left(v_order.id::text, 8) || ' مسعّر بس ما انبعت لأي سائق لأنو ما في ولا سائق متصل. لما يتصل سائق أرسله أو أسنده.'
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.orders set no_response_alerted_at = now() where id = v_order.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function private.flag_unanswered_orders() from public, anon;

-- A driver came online while priced orders are waiting for one.
create or replace function private.alert_admins_driver_online()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_waiting integer; v_oldest uuid; v_event bigint; v_name text;
begin
  if not exists (select 1 from public.user_roles ur where ur.user_id = new.user_id and ur.role = 'driver') then return new; end if;
  select count(*), (array_agg(o.id order by o.delivery_quote_set_at))[1] into v_waiting, v_oldest
    from public.orders o where o.status = 'quoted' and o.driver_id is null and o.delivery_quote_set_at is not null;
  if v_waiting = 0 or v_oldest is null then return new; end if;
  if exists (select 1 from public.notifications n where n.event_type = 'driver_online_waiting_orders' and n.created_at > now() - interval '10 minutes') then
    return new;
  end if;
  select coalesce(nullif(btrim(p.display_name), ''), 'سائق') into v_name from public.profiles p where p.id = new.user_id;
  insert into public.order_events(order_id, event_type, details)
    values (v_oldest, 'no_driver_response', jsonb_build_object('reason', 'driver_online', 'driver_id', new.user_id, 'waiting_orders', v_waiting))
    returning id into v_event;
  insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select ur.user_id, v_oldest, v_event, 'driver_online_waiting_orders', 'صار في سائق متصل',
      coalesce(v_name, 'سائق') || ' صار متصل، و' || case when v_waiting = 1 then 'في طلب مسعّر ناطر سائق' else 'في ' || v_waiting || ' طلبات مسعّرة ناطرة سائق' end || '. افتح الطلبات وأرسلها هلق.'
    from public.user_roles ur where ur.role = 'super_admin'
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  return new;
end;
$$;
revoke all on function private.alert_admins_driver_online() from public, anon, authenticated;

drop trigger if exists driver_online_alert_admins on public.driver_profiles;
create trigger driver_online_alert_admins
  after update of is_online on public.driver_profiles
  for each row when (new.is_online and not old.is_online and new.review_status = 'approved')
  execute function private.alert_admins_driver_online();
