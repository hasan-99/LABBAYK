-- The administration sends a written (ordinary) order to a shop it picks.
--
-- A customer wrote his order outside the shops («بدي ٢ شاورما من مأكولات …»). The administration can now price it
-- and, in the same step, hand it to an open shop:
--   * a shop whose owner answers its orders gets it first (it rings there); when the owner accepts, it goes on to
--     the drivers, exactly like an order the customer placed inside that shop;
--   * any other shop: the order goes straight to the drivers as an order from that shop.
-- The same step serves an order a shop refused: the administration sends it to another shop.
--
-- The driver the administration picked while pricing is remembered (orders.store_driver_id): when the shop accepts,
-- the offer goes to him alone. If he is no longer available then (offline, or already holding two orders), the
-- offer goes to every available driver, as before, so the order is never stuck.
--
-- The administration may reword the order while handing it over (the customer then reads the new wording in his
-- orders); the old wording is kept in the audit log.
--
-- Nothing new is sent to the customer by this file. No order event is written for the hand-over (every order event
-- notifies the customer); it is kept in the administration's audit log.
--
-- New:      orders.store_driver_id, orders.store_assigned_by,
--           public.admin_send_order_to_store, public.admin_stores_for_order
-- Replaced: private.offer_store_order_to_drivers (honours the chosen driver),
--           private.admin_price_and_dispatch_checked (remembers the chosen driver for a shop that answers first)

alter table public.orders add column if not exists store_driver_id uuid;
alter table public.orders add column if not exists store_assigned_by uuid;
-- the offer to the chosen driver: when it went out, how many times he was rung again, and when
alter table public.orders add column if not exists store_driver_offered_at timestamptz;
alter table public.orders add column if not exists store_driver_rings integer;
alter table public.orders add column if not exists store_driver_rung_at timestamptz;
-- already there after «store_order_followups»; repeated so this file never depends on it
alter table public.orders add column if not exists store_reject_nag_at timestamptz;
alter table public.orders add column if not exists store_prep_nag_at timestamptz;

-- ---------------------------------------------------------------- 1. the offer after the shop accepts
create or replace function private.offer_store_order_to_drivers(p_order_id uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer; v_driver uuid; v_event bigint; v_name text; v_store text; v_no text;
begin
  select o.store_driver_id into v_driver from public.orders o where o.id = p_order_id;
  if v_driver is not null and exists (
    select 1 from public.driver_profiles dp
    join public.user_roles ur on ur.user_id = dp.user_id and ur.role = 'driver'
    where dp.user_id = v_driver and dp.review_status = 'approved' and dp.is_online
      and (select count(*) from public.orders b where b.driver_id = dp.user_id
            and b.status in ('accepted','assigned','shopping','awaiting_approval','purchased','delivering')) < 2
  ) then
    -- the driver the administration picked: he alone
    update public.order_offers set status = 'expired', responded_at = now()
      where order_id = p_order_id and status = 'pending' and driver_id <> v_driver;
    insert into public.order_offers(order_id, driver_id, expires_at)
      values (p_order_id, v_driver, now() + interval '10 minutes')
      on conflict (order_id, driver_id) do update set status = 'pending', expires_at = excluded.expires_at, created_at = now(), responded_at = null
        where public.order_offers.status <> 'accepted';
    update public.orders set status = 'searching', offers_widen_at = null,
      store_driver_offered_at = now(), store_driver_rings = 0, store_driver_rung_at = null
      where id = p_order_id;
    return 1;
  end if;

  insert into public.order_offers(order_id, driver_id, expires_at)
    select p_order_id, dp.user_id, now() + interval '10 minutes'
    from public.driver_profiles dp
    join public.user_roles ur on ur.user_id = dp.user_id and ur.role = 'driver'
    where dp.review_status = 'approved' and dp.is_online
      and (select count(*) from public.orders b where b.driver_id = dp.user_id
            and b.status in ('accepted','assigned','shopping','awaiting_approval','purchased','delivering')) < 2
    on conflict (order_id, driver_id) do update set status = 'pending', expires_at = excluded.expires_at, created_at = now(), responded_at = null
      where public.order_offers.status <> 'accepted';
  get diagnostics v_count = row_count;
  update public.orders set status = 'searching', offers_widen_at = null,
    store_driver_id = null, store_driver_offered_at = null, store_driver_rings = null, store_driver_rung_at = null
    where id = p_order_id;

  if v_driver is not null then
    -- the picked driver went offline or is full: the order went to everyone, and the administration is told
    select coalesce(nullif(btrim(p.display_name), ''), 'السائق') into v_name from public.profiles p where p.id = v_driver;
    select s.name into v_store from public.orders o join public.stores s on s.id = o.store_id where o.id = p_order_id;
    v_no := left(p_order_id::text, 6);
    insert into public.order_events(order_id, event_type, details)
      values (p_order_id, 'no_driver_response', jsonb_build_object('reason', 'chosen_driver_unavailable', 'driver_id', v_driver, 'offered_driver_count', v_count))
      returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, p_order_id, v_event, 'no_driver_response', '🔔 السائق يلي اخترتو مو متاح',
        coalesce(v_name, 'السائق') || ' مو متاح هلق، ' || case when v_count > 0
          then 'فالطلب #' || v_no || coalesce(' من ' || v_store, '') || ' راح لكل السائقين المتاحين (' || v_count || ').'
          else 'وما في ولا سائق متاح للطلب #' || v_no || coalesce(' من ' || v_store, '') || '. أسندو لسائق بس يتوفر.' end
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  end if;
  return v_count;
end;
$$;
revoke all on function private.offer_store_order_to_drivers(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 2. pricing remembers the chosen driver
-- Same as before, plus: for an order that goes to its shop first, the chosen driver is kept on the order.
create or replace function private.admin_price_and_dispatch_checked(
  p_order_id uuid, p_fee_minor bigint, p_driver_id uuid, p_reason text, p_expected_quote_at timestamptz
) returns integer language plpgsql security definer set search_path = ''
as $checked$
declare v_quote_at timestamptz; v_store uuid; v_store_status text; v_status text; v_driver uuid;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  select o.delivery_quote_set_at, o.store_id, o.store_status, o.status, o.driver_id
    into v_quote_at, v_store, v_store_status, v_status, v_driver
    from public.orders o where o.id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_quote_at is distinct from p_expected_quote_at then
    raise exception 'Order quote changed';
  end if;
  if v_store is not null and v_driver is null and v_status in ('requested', 'quoted') then
    if v_store_status = 'rejected' then raise exception 'Store rejected this order'; end if;
    if v_store_status = 'new' or (v_store_status is null and private.store_takes_orders(v_store)) then
      if p_driver_id is not null and not exists (
        select 1 from public.driver_profiles dp
        join public.user_roles ur on ur.user_id = dp.user_id and ur.role = 'driver'
        where dp.user_id = p_driver_id and dp.review_status = 'approved' and dp.is_online
      ) then raise exception 'Selected driver is not available'; end if;
      update public.orders set store_driver_id = p_driver_id, store_driver_offered_at = null, store_driver_rings = null, store_driver_rung_at = null
        where id = p_order_id;
      return private.send_order_to_store(p_order_id, p_fee_minor, p_reason);
    end if;
  end if;
  -- a fresh dispatch by the administration: the earlier single-driver offer is no longer followed
  update public.orders set store_driver_offered_at = null where id = p_order_id and store_driver_offered_at is not null;
  return private.admin_price_and_dispatch_order(p_order_id, p_fee_minor, p_driver_id, p_reason);
end;
$checked$;
revoke all on function private.admin_price_and_dispatch_checked(uuid,bigint,uuid,text,timestamptz) from public, anon;
grant execute on function private.admin_price_and_dispatch_checked(uuid,bigint,uuid,text,timestamptz) to authenticated;

-- ---------------------------------------------------------------- 3. is the shop open now
create or replace function private.store_open_now(p_store_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select s.visible
    and (s.paused_until is null or s.paused_until <= now())
    and (s.open_hour = s.close_hour
      or case when s.open_hour < s.close_hour
           then h.hour >= s.open_hour and h.hour < s.close_hour
           else h.hour >= s.open_hour or h.hour < s.close_hour end)
  from public.stores s, (select extract(hour from now() at time zone 'Asia/Damascus')::int as hour) h
  where s.id = p_store_id
$$;
revoke all on function private.store_open_now(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 4. the shops the administration can pick
create or replace function public.admin_stores_for_order()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'area', s.area,
        'open', coalesce(private.store_open_now(s.id), false),
        'owner_answers', private.store_takes_orders(s.id))
      order by s.sort_order, s.name)
    from public.stores s where s.visible), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_stores_for_order() from public, anon;
grant execute on function public.admin_stores_for_order() to authenticated;

-- ---------------------------------------------------------------- 5. price the order and hand it to a shop
-- Returns what the pricing call returns: -1 = waiting at the shop, otherwise the number of drivers offered.
-- p_request_text: the administration may reword the order for the shop; null keeps the customer's own words.
drop function if exists public.admin_send_order_to_store(uuid,uuid,bigint,uuid,text,timestamptz);
create or replace function public.admin_send_order_to_store(
  p_order_id uuid, p_store_id uuid, p_fee_minor bigint, p_driver_id uuid, p_reason text, p_expected_quote_at timestamptz,
  p_request_text text default null
) returns integer language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.orders%rowtype; v_name text; v_text text := nullif(trim(p_request_text), '');
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.delivery_quote_set_at is distinct from p_expected_quote_at then raise exception 'Order quote changed'; end if;
  if v_order.status not in ('requested', 'quoted') or v_order.driver_id is not null then
    raise exception 'Order is not ready for pricing or dispatch';
  end if;
  -- only a written order, or one its shop refused
  if v_order.store_id is not null and v_order.store_status is distinct from 'rejected' then
    raise exception 'Order already belongs to a store';
  end if;
  if v_order.store_id = p_store_id then raise exception 'Store rejected this order'; end if;
  select s.name into v_name from public.stores s where s.id = p_store_id and s.visible;
  if not found then raise exception 'Store not available'; end if;
  if not coalesce(private.store_open_now(p_store_id), false) then raise exception 'Store is closed now'; end if;
  if p_request_text is not null and (v_text is null or char_length(v_text) > 4000) then raise exception 'Invalid request'; end if;
  if v_text is not distinct from trim(v_order.request_text) then v_text := null; end if;

  update public.orders set store_id = p_store_id, store_status = null, store_prep_minutes = null, store_price_minor = null,
    store_responded_at = null, store_ready_at = null, store_reject_reason = null, store_sent_at = null,
    store_last_nag_at = null, store_admin_alerted_at = null, store_no_driver_alerted_at = null,
    store_reject_nag_at = null, store_prep_nag_at = null, store_accepted_by_admin = false,
    store_assigned_by = v_actor, store_driver_id = p_driver_id,
    store_driver_offered_at = null, store_driver_rings = null, store_driver_rung_at = null,
    request_text = coalesce(v_text, request_text)
    where id = p_order_id;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
    values (v_actor, 'send_order_to_store', 'order', p_order_id::text, 'تحويل الطلب لمحل: ' || v_name,
      jsonb_build_object('store_id', v_order.store_id, 'store_status', v_order.store_status)
        || case when v_text is null then '{}'::jsonb else jsonb_build_object('request_text', v_order.request_text) end,
      jsonb_build_object('store_id', p_store_id, 'driver_id', p_driver_id)
        || case when v_text is null then '{}'::jsonb else jsonb_build_object('request_text', v_text) end);

  -- from here it is a shop order: the usual pricing sends it to the shop's owner or straight to the drivers
  return private.admin_price_and_dispatch_checked(p_order_id, p_fee_minor, p_driver_id, p_reason, p_expected_quote_at);
end;
$$;
revoke all on function public.admin_send_order_to_store(uuid,uuid,bigint,uuid,text,timestamptz,text) from public, anon;
grant execute on function public.admin_send_order_to_store(uuid,uuid,bigint,uuid,text,timestamptz,text) to authenticated;

-- ---------------------------------------------------------------- the per-minute job, with the chosen driver
-- Same as «store_owner_accepts_orders», plus: (b) leaves alone an order waiting on the picked driver, and (c) follows it.
create or replace function private.nag_store_orders()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_order record; v_event bigint; v_count integer := 0; v_minutes integer; v_no text;
begin
  -- a. the shop has not answered: ring its owners again; after 5 minutes tell the administrators once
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
    if v_order.store_admin_alerted_at is null and v_order.store_sent_at <= now() - interval '5 minutes' then
      insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
        select ur.user_id, v_order.id, v_event, 'store_unanswered_admin', '🔔 المحل ما رد عالطلب',
          v_order.store_name || ' ما رد عالطلب #' || v_no || ' من 5 دقايق. تواصل معو، أو اقبل الطلب عنو.'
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
        and (select count(*) from public.orders b where b.driver_id = dp.user_id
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

notify pgrst, 'reload schema';
