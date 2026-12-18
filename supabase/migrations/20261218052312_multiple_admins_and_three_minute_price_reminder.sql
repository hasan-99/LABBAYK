-- Keep one membership per user/role. Role assignment remains restricted to trusted operators.
-- The first-admin bootstrap stays one-time. This migration grants no account admin access.
set local lock_timeout = '4s';
create index if not exists user_roles_admin_members on public.user_roles (user_id)
  where role = 'super_admin'::public.app_role;
drop index if exists public.user_roles_single_super_admin;

-- Notify every admin, including an admin who submitted an order as a customer.
-- UNION and the existing per-recipient event index keep delivery unique.
CREATE OR REPLACE FUNCTION private.notify_order_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  where targets.recipient_id is not null
    and (targets.recipient_id is distinct from new.actor_id
      or (new.event_type = 'order_requested' and exists (
        select 1 from public.user_roles a where a.user_id = targets.recipient_id and a.role = 'super_admin'
      )))
  on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  return new;
end;
$function$
;

-- Change only the unpriced reminder. Keep driver timeouts and the one-day cutoff.
CREATE OR REPLACE FUNCTION private.flag_unanswered_orders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- Not priced yet: remind the administrators once, 3 minutes after the order arrived.
  -- (Orders older than a day are left alone, so applying this does not ring for old forgotten rows.)
  for v_order in
    select o.id, s.name as store_name from public.orders o left join public.stores s on s.id = o.store_id
    where o.status = 'requested' and o.delivery_quote_set_at is null and o.price_reminded_at is null
      and o.created_at <= now() - interval '3 minutes' and o.created_at > now() - interval '1 day'
    for update of o skip locked
  loop
    insert into public.order_events(order_id, event_type) values (v_order.id, 'order_waiting_price') returning id into v_event;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select ur.user_id, v_order.id, v_event, 'order_waiting_price', 'طلب ناطر تسعير',
        'الطلب #' || left(v_order.id::text, 8) || case when v_order.store_name is not null then ' من ' || v_order.store_name else '' end
          || ' صرلو 3 دقايق بلا أجرة. سعّره وابعته لسائق.'
      from public.user_roles ur where ur.role = 'super_admin'
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
    update public.orders set price_reminded_at = now() where id = v_order.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$
;

-- Compare the quote the operator saw under the same row lock as dispatch.
-- The existing four-argument RPC remains available to older installations.
create or replace function private.admin_price_and_dispatch_checked(
  p_order_id uuid, p_fee_minor bigint, p_driver_id uuid, p_reason text, p_expected_quote_at timestamptz
) returns integer language plpgsql security definer set search_path = ''
as $checked$
declare v_quote_at timestamptz;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  select o.delivery_quote_set_at into v_quote_at from public.orders o where o.id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_quote_at is distinct from p_expected_quote_at then
    raise exception 'Order quote changed';
  end if;
  return private.admin_price_and_dispatch_order(p_order_id, p_fee_minor, p_driver_id, p_reason);
end;
$checked$;
revoke all on function private.admin_price_and_dispatch_checked(uuid,bigint,uuid,text,timestamptz) from public, anon;
grant execute on function private.admin_price_and_dispatch_checked(uuid,bigint,uuid,text,timestamptz) to authenticated;

create or replace function public.admin_price_and_dispatch_checked(
  p_order_id uuid, p_fee_minor bigint, p_driver_id uuid, p_reason text, p_expected_quote_at timestamptz
) returns integer language sql security invoker set search_path = ''
as $checked$ select private.admin_price_and_dispatch_checked($1,$2,$3,$4,$5); $checked$;
revoke all on function public.admin_price_and_dispatch_checked(uuid,bigint,uuid,text,timestamptz) from public, anon;
grant execute on function public.admin_price_and_dispatch_checked(uuid,bigint,uuid,text,timestamptz) to authenticated;
notify pgrst, 'reload schema';
