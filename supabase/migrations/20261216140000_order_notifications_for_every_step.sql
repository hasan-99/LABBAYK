-- Notifications along an order, after the shop owner left the order flow (20261216130000).
-- A walk through every step showed these gaps:
--   1. A new shop order told the administrators «طلب جديد» without the shop's name.
--   2. A driver's offer did not say the order is from a shop.
--   3. The customer got «تحديث على الطلب» with no meaning when the driver started shopping, again when he typed
--      the amount, and (shop orders) two notifications for the one moment the driver collected the order.
--   4. The customer got the administrators' texts: «اعتذر سائق عن العرض» and «تم تسجيل التسوية النقدية والعمولة».
--   5. The «كسبت نقطة» push went out with the default text (the text was corrected after the push was sent).
--   6. An order nobody priced waited with a single ring at creation. Now the administrators are reminded once,
--      5 minutes later.
--   7. The driver read a shop's name from the public shop list, so a shop hidden meanwhile showed as «المحل».
--      driver_order_shops gives him the shop (name, area, number) of his orders and of his pending offers.
-- Safe to run more than once.

begin;

-- ---------------------------------------------------------------- 1. shop order: name the shop from the start
-- The order row gets its store_id right after it is created, which is after the «order_requested» event went out.
-- So the shop's name is handed to the notification through a setting that lives for this transaction only.
create or replace function public.create_store_order(
  p_store_id uuid, p_idempotency_key uuid, p_address_id uuid, p_request_text text,
  p_is_urgent boolean, p_loyalty_discount_tier_points integer
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store public.stores%rowtype; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  -- a retry of a request that already went through (the answer was lost on the way back)
  select id into v_id from public.orders where customer_id = auth.uid() and idempotency_key = p_idempotency_key and store_id = p_store_id;
  if v_id is not null then return v_id; end if;
  select * into v_store from public.stores where id = p_store_id and visible;
  if not found then raise exception 'Store is not available'; end if;
  if v_store.paused_until is not null and v_store.paused_until > now() then raise exception 'Store is not accepting orders'; end if;
  if not private.store_is_open(v_store.open_hour, v_store.close_hour) then raise exception 'Store is closed'; end if;
  perform pg_catalog.set_config('labbayk.new_order_store', v_store.name, true);
  v_id := private.create_customer_order(p_idempotency_key, p_address_id, p_request_text, p_is_urgent, p_loyalty_discount_tier_points);
  perform pg_catalog.set_config('labbayk.new_order_store', '', true);
  -- store_status stays empty: the shop has no stage of its own. It becomes 'picked' when the driver collects the order.
  update public.orders set store_id = p_store_id where id = v_id and store_id is null;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- 2. one notification per step, each with a meaning
create or replace function private.notify_order_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders%rowtype;
  v_title text;
  v_body text;
  v_customer_body text;
  v_store text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found then return new; end if;

  -- The amount the driver typed: the purchase confirmation follows in the same moment and says it all.
  if new.event_type = 'purchase_amount_proposed_within_budget' then return new; end if;
  -- A shop order: «السائق استلم طلبك من …» (store_order_picked_notification) covers the pickup.
  if new.event_type = 'purchase_completed' and v_order.store_id is not null then return new; end if;

  if v_order.store_id is not null then
    select name into v_store from public.stores where id = v_order.store_id;
  elsif new.event_type = 'order_requested' then
    v_store := nullif(pg_catalog.current_setting('labbayk.new_order_store', true), '');
  end if;

  v_title := case new.event_type
    when 'order_requested' then case when v_store is not null then 'طلب جديد من محل' else 'طلب جديد' end
    when 'delivery_quote_set' then 'أجرة التوصيل جاهزة'
    when 'delivery_quote_approved' then 'وافق العميل على أجرة التوصيل'
    when 'delivery_quote_rejected' then 'رفض العميل أجرة التوصيل'
    when 'offers_dispatched' then 'عم نفتش على سائق'
    when 'driver_accepted' then 'السائق قبل طلبك'
    when 'driver_declined_offer' then 'عرض سائق'
    when 'shopping_started' then 'السائق عم يشتري طلبك'
    when 'purchase_recorded' then 'تحديث على المشتريات'
    when 'purchase_approval_requested' then 'بحاجة لموافقتك'
    when 'purchase_approved' then 'تمت الموافقة على المشتريات'
    when 'purchase_rejected' then 'تم رفض المبلغ المقترح'
    when 'purchase_completed' then 'تم تأكيد الشراء'
    when 'delivery_started' then 'طلبك بالطريق'
    when 'delivery_confirmed' then 'تم تأكيد التسليم'
    when 'customer_cancelled' then 'تم إلغاء الطلب'
    when 'admin_cancelled' then 'تم إلغاء الطلب'
    when 'cash_settled' then 'اكتملت تسوية الطلب'
    when 'loyalty_point_earned' then 'كسبت نقطة لَبّيك'
    when 'order_paused_by_admin' then 'الطلب متوقف مؤقتاً'
    else 'تحديث على الطلب'
  end;

  v_body := case new.event_type
    when 'order_requested' then case when v_store is not null then 'وصل طلب جديد من ' || v_store || '. سعّره وابعته لسائق.' else 'وصل طلب جديد لفريق التشغيل.' end
    when 'delivery_quote_set' then 'حدد فريق التشغيل أجرة التوصيل. افتح طلبك لمتابعة حالته.'
    when 'delivery_quote_approved' then 'وافق العميل على أجرة التوصيل. صار الطلب جاهزاً للتوزيع.'
    when 'delivery_quote_rejected' then 'رفض العميل أجرة التوصيل وأُلغي الطلب.'
    when 'offers_dispatched' then 'انرسل الطلب للسائقين المتاحين بدمشق وريفها.'
    when 'driver_accepted' then 'تم قبول الطلب. تابع التفاصيل من طلباتك.'
    when 'driver_declined_offer' then 'اعتذر سائق عن العرض؛ الطلب بحاجة لمتابعة.'
    when 'shopping_started' then case when v_store is not null then 'السائق بالطريق لـ ' || v_store || ' ليشتري طلبك.' else 'السائق بدأ يشتري طلبك.' end
    when 'purchase_recorded' then 'حدّث السائق مبلغ المشتريات المقترح.'
    when 'purchase_approval_requested' then 'راجع مبلغ المشتريات المقترح قبل ما يكمل السائق.'
    when 'purchase_approved' then 'وافق العميل؛ فيك تكمل تنفيذ الطلب.'
    when 'purchase_rejected' then 'رفض العميل مبلغ المشتريات المقترح.'
    when 'purchase_completed' then 'أكد السائق إتمام الشراء.'
    when 'delivery_started' then 'السائق بدأ التوصيل إليك.'
    when 'delivery_confirmed' then 'تأكد تسليم الطلب بنجاح.'
    when 'customer_cancelled' then 'ألغى العميل الطلب؛ راجع حالة المهمة.'
    when 'admin_cancelled' then 'ألغت الإدارة الطلب.'
    when 'cash_settled' then 'تم تسجيل التسوية النقدية والعمولة.'
    when 'loyalty_point_earned' then 'أضفنا نقطة إلى رصيدك بعد اكتمال الطلب.'
    when 'order_paused_by_admin' then 'وقّفت الإدارة الطلب مؤقتاً لمراجعته. رح تتواصل معك.'
    else 'في تحديث جديد. افتح الطلب لمراجعة حالته.'
  end;

  v_customer_body := case
    when new.event_type = 'admin_cancelled'
      and nullif(pg_catalog.btrim(new.details ->> 'reason'), '') is not null
      then pg_catalog.left('تم إلغاء طلبك من الإدارة. السبب: ' || pg_catalog.btrim(new.details ->> 'reason'), 300)
    else v_body
  end;

  insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
  select targets.recipient_id, new.order_id, new.id, new.event_type, v_title,
    case when targets.recipient_id = v_order.customer_id then v_customer_body else v_body end
  from (
    -- the customer is not told about a driver's refusal or the cash accounting: those are the administrators' business
    select v_order.customer_id as recipient_id where new.event_type not in ('driver_declined_offer', 'cash_settled')
    -- the point is the customer's alone
    union select v_order.driver_id where v_order.driver_id is not null and new.event_type <> 'loyalty_point_earned'
    union select ur.user_id from public.user_roles ur where ur.role = 'super_admin'
      and new.event_type in ('order_requested', 'delivery_quote_approved', 'delivery_quote_rejected', 'customer_cancelled', 'admin_cancelled', 'driver_declined_offer', 'cash_settled')
  ) targets
  where targets.recipient_id is not null and targets.recipient_id is distinct from new.actor_id
  on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  return new;
end;
$$;

-- «order_waiting_price» (section 4) is sent by its own function, like the other reminders.
drop trigger if exists order_event_notification on public.order_events;
create trigger order_event_notification after insert on public.order_events
  for each row when (new.event_type not in (
    'no_driver_response', 'customer_wait_notice', 'order_waiting_price',
    'order_delay_driver_shopping', 'order_delay_admin_shopping',
    'order_delay_driver_delivery', 'order_delay_admin_delivery',
    'store_unanswered',
    'store_accepted', 'store_rejected', 'store_ready', 'store_item_added', 'store_picked'
  ))
  execute function private.notify_order_event();

-- ---------------------------------------------------------------- 3. the driver's offer says which shop
create or replace function private.notify_driver_offer()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_urgent boolean; v_store text;
begin
  if tg_op='INSERT' then
    if new.status<>'pending' then return new; end if;
  elsif old.status='pending' or new.status<>'pending' then return new;
  end if;
  select o.is_urgent, s.name into v_urgent, v_store
    from public.orders o left join public.stores s on s.id = o.store_id where o.id=new.order_id;
  insert into public.notifications(recipient_id,order_id,source_offer_id,event_type,title,body)
    values(new.driver_id,new.order_id,new.id,'offer_received',
      case when coalesce(v_urgent,false) then '⚡ وصلك عرض توصيل مستعجل' else 'وصلك عرض توصيل جديد' end,
      case when v_store is not null then 'الطلب من ' || v_store || '. ' else '' end
        || 'افتح التطبيق لمراجعة تفاصيل الطلب والرد قبل انتهاء المهلة.');
  return new;
end;
$$;

-- ---------------------------------------------------------------- 4. an order nobody priced
-- Every order now waits for an administrator's price. One reminder, 5 minutes after the order arrived.
alter table public.orders add column if not exists price_reminded_at timestamptz;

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
  -- Not priced yet: remind the administrators once, 5 minutes after the order arrived.
  -- (Orders older than a day are left alone, so applying this does not ring for old forgotten rows.)
  for v_order in
    select o.id, s.name as store_name from public.orders o left join public.stores s on s.id = o.store_id
    where o.status = 'requested' and o.price_reminded_at is null
      and o.created_at <= now() - interval '5 minutes' and o.created_at > now() - interval '1 day'
    for update of o skip locked
  loop
    insert into public.order_events(order_id, event_type) values (v_order.id, 'order_waiting_price') returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, v_order.id, v_event, 'order_waiting_price', 'طلب ناطر تسعير',
        'الطلب #' || left(v_order.id::text, 8) || case when v_order.store_name is not null then ' من ' || v_order.store_name else '' end
          || ' صرلو أكتر من 5 دقايق بلا أجرة. سعّره وابعته لسائق.'
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.orders set price_reminded_at = now() where id = v_order.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function private.flag_unanswered_orders() from public, anon;

-- The reminder rings like a new order does.
create or replace function private.dispatch_expo_push_for_notification()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_messages jsonb;
  v_urgent boolean := new.event_type in ('store_order_new', 'store_unanswered', 'store_both_accepted', 'store_order_cancelled', 'no_driver_response', 'order_requested', 'offer_received', 'order_waiting_price');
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

-- ---------------------------------------------------------------- 5. the driver's shops, hidden or not
-- The shop of each order the driver holds and of each offer waiting for his answer. The number comes only
-- with an order he accepted.
create or replace function public.driver_order_shops()
returns table(order_id uuid, store_id uuid, name text, area text, phone text)
language sql stable security definer set search_path = '' as $$
  select o.id, s.id, s.name, s.area, case when o.driver_id = auth.uid() then c.phone end
  from public.orders o
  join public.stores s on s.id = o.store_id
  left join public.store_contacts c on c.store_id = s.id
  where o.status not in ('cancelled', 'delivered', 'settled')
    and (o.driver_id = auth.uid()
      or exists (select 1 from public.order_offers f
        where f.order_id = o.id and f.driver_id = auth.uid() and f.status = 'pending' and f.expires_at > now()))
$$;
revoke all on function public.driver_order_shops() from public, anon;
grant execute on function public.driver_order_shops() to authenticated;

commit;
