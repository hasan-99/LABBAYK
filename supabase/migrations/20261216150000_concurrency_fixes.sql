-- Three fixes found by running the order flow under simultaneous requests on a scratch database.
-- No table, column, grant or app change: each function below is its current definition with one addition.
-- Safe to run more than once.
--
-- 1) accept_order_offer locked the driver's offer first and the order second. Cancelling, re-pricing and the
--    winning accept lock the order first and then update its offers, so two requests in the same instant waited
--    on each other until PostgreSQL ended one after a second (deadlock). No order ever went to two drivers, but
--    every driver waited, and a customer's cancel could fail while the order stayed with the driver.
--    Now the order is locked first here too.
-- 2) The welcome offer counts the customer's earlier orders when a new one is inserted. Two inserts in the same
--    instant each saw the same count. The current app functions already take a per-customer lock before the
--    insert; the older create_customer_order overloads, still callable, do not. The count now takes its own
--    per-customer lock, so the limit holds whichever function inserts the order.
-- 3) flag_order_delay_alerts (every minute) read the events of every order that ever had a driver. It now
--    looks only at orders that are being shopped or delivered, the only ones it can alert on.

CREATE OR REPLACE FUNCTION private.accept_order_offer(p_offer_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_driver_id uuid:=auth.uid(); v_offer public.order_offers%rowtype; v_order public.orders%rowtype; v_order_id uuid;
begin
  if v_driver_id is null then raise exception 'Authentication required'; end if;
  perform 1 from public.driver_profiles dp join public.user_roles ur on ur.user_id=dp.user_id
    where dp.user_id=v_driver_id and ur.role='driver' and dp.review_status='approved' and dp.is_online for update of dp;
  if not found then raise exception 'Approved online driver access required'; end if;
  -- The order is locked before the offer: the same order every other writer of this order uses.
  select order_id into v_order_id from public.order_offers where id=p_offer_id and driver_id=v_driver_id;
  if not found then raise exception 'Offer expired or unavailable'; end if;
  select * into v_order from public.orders where id=v_order_id for update;
  select * into v_offer from public.order_offers where id=p_offer_id and driver_id=v_driver_id and status='pending' and expires_at>now() for update;
  if not found then raise exception 'Offer expired or unavailable'; end if;
  if v_order.id is null or v_order.status<>'searching' or v_order.driver_id is not null then raise exception 'Another driver already accepted this order'; end if;
  update public.orders set status='accepted',driver_id=v_driver_id,accepted_at=now() where id=v_order.id;
  update public.order_offers set status='accepted',responded_at=now() where id=v_offer.id;
  update public.order_offers set status='revoked',responded_at=now() where order_id=v_order.id and id<>v_offer.id and status='pending';
  insert into public.order_events(order_id,actor_id,event_type) values(v_order.id,v_driver_id,'driver_accepted');
  return v_order.id;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.apply_loyalty_delivery_discount()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_enabled boolean;
  v_free_orders integer;
  v_started timestamptz;
begin
  if tg_op = 'INSERT' then
    -- Never taken from the caller.
    new.welcome_free_delivery := false;
    if new.customer_id is not null and new.loyalty_discount_tier_points = 0 then
      select welcome_enabled, welcome_free_orders, welcome_started_at into v_enabled, v_free_orders, v_started from public.app_offers where id = 1;
      if coalesce(v_enabled, false) and v_started is not null then
        -- One order at a time per customer while the free orders are counted; released when the insert commits.
        perform pg_advisory_xact_lock(hashtextextended('welcome:' || new.customer_id::text, 0));
      end if;
      if coalesce(v_enabled, false) and v_started is not null and (
        select count(*) from public.orders o where o.customer_id = new.customer_id and o.status <> 'cancelled' and o.created_at >= v_started
      ) < v_free_orders then
        new.welcome_free_delivery := true;
      end if;
    end if;
  end if;
  if new.welcome_free_delivery then
    new.loyalty_discount_minor := new.delivery_fee_minor;
  else
    new.loyalty_discount_minor := least(new.delivery_fee_minor,
      private.loyalty_discount_for(new.delivery_fee_minor,new.loyalty_discount_tier_points));
  end if;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION private.flag_order_delay_alerts()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_order record;
  v_event bigint;
  v_count integer := 0;
  v_body text;
begin
  for v_order in
    select o.id, o.driver_id, o.status,
      o.shopping_driver_alerted_at, o.shopping_admin_alerted_at,
      o.delivery_driver_alerted_at, o.delivery_admin_alerted_at,
      case when o.status = 'shopping' then
        -- a store order is not late while the store is still preparing it: count from when it should be ready
        greatest(e.shopping_started_at, case when o.store_id is not null and o.store_status = 'preparing' and o.store_responded_at is not null and o.store_prep_minutes is not null
          then o.store_responded_at + o.store_prep_minutes * interval '1 minute' end)
        else e.delivery_started_at end as stage_started_at
    from public.orders o
    cross join lateral (
      select
        max(oe.created_at) filter (where oe.event_type = 'shopping_started') as shopping_started_at,
        max(oe.created_at) filter (where oe.event_type = 'delivery_started') as delivery_started_at
      from public.order_events oe where oe.order_id = o.id
    ) e
    where o.driver_id is not null and o.status in ('shopping','delivering')
      and (
        (o.status = 'shopping' and e.shopping_started_at is not null and greatest(e.shopping_started_at, case when o.store_id is not null and o.store_status = 'preparing' and o.store_responded_at is not null and o.store_prep_minutes is not null then o.store_responded_at + o.store_prep_minutes * interval '1 minute' end) <= now() - interval '30 minutes'
          and (o.shopping_driver_alerted_at is null or (o.shopping_admin_alerted_at is null and greatest(e.shopping_started_at, case when o.store_id is not null and o.store_status = 'preparing' and o.store_responded_at is not null and o.store_prep_minutes is not null then o.store_responded_at + o.store_prep_minutes * interval '1 minute' end) <= now() - interval '40 minutes')))
        or
        (o.status = 'delivering' and e.delivery_started_at is not null and e.delivery_started_at <= now() - interval '30 minutes'
          and (o.delivery_driver_alerted_at is null or (o.delivery_admin_alerted_at is null and e.delivery_started_at <= now() - interval '45 minutes')))
      )
    order by o.updated_at
    for update of o skip locked
  loop
    if v_order.status = 'shopping' then
      if v_order.shopping_driver_alerted_at is null and v_order.stage_started_at <= now() - interval '30 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_driver_shopping', jsonb_build_object('stage', 'shopping', 'threshold_minutes', 30))
          returning id into v_event;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' صارله أكثر من 30 دقيقة بالتسوّق. حدّث الحالة أو تواصل مع الإدارة.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          values (v_order.driver_id, v_order.id, v_event, 'order_delay_driver_shopping', 'تأخير في تنفيذ الطلب', v_body)
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set shopping_driver_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
      if v_order.shopping_admin_alerted_at is null and v_order.stage_started_at <= now() - interval '40 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_admin_shopping', jsonb_build_object('stage', 'shopping', 'threshold_minutes', 40))
          returning id into v_event;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' متأخر في التسوّق منذ أكثر من 40 دقيقة. افتح الطلب للمتابعة.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          select ur.user_id, v_order.id, v_event, 'order_delay_admin_shopping', 'طلب متأخر في التسوّق', v_body
          from public.user_roles ur where ur.role = 'super_admin'
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set shopping_admin_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
    elsif v_order.status = 'delivering' then
      if v_order.delivery_driver_alerted_at is null and v_order.stage_started_at <= now() - interval '30 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_driver_delivery', jsonb_build_object('stage', 'delivering', 'threshold_minutes', 30))
          returning id into v_event;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' صارله أكثر من 30 دقيقة بالطريق. حدّث حالته أو تواصل مع الإدارة.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          values (v_order.driver_id, v_order.id, v_event, 'order_delay_driver_delivery', 'تأخير في توصيل الطلب', v_body)
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set delivery_driver_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
      if v_order.delivery_admin_alerted_at is null and v_order.stage_started_at <= now() - interval '45 minutes' then
        insert into public.order_events(order_id, event_type, details)
          values (v_order.id, 'order_delay_admin_delivery', jsonb_build_object('stage', 'delivering', 'threshold_minutes', 45))
          returning id into v_event;
        v_body := 'الطلب #' || left(v_order.id::text, 6) || ' متأخر بالتوصيل منذ أكثر من 45 دقيقة. افتح الطلب للمتابعة.';
        insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
          select ur.user_id, v_order.id, v_event, 'order_delay_admin_delivery', 'طلب متأخر بالتوصيل', v_body
          from public.user_roles ur where ur.role = 'super_admin'
          on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
        update public.orders set delivery_admin_alerted_at = now() where id = v_order.id;
        v_count := v_count + 1;
      end if;
    end if;
  end loop;
  return v_count;
end;
$function$
;

