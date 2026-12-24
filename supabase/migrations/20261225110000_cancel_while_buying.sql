-- While the driver is buying («عم يشتري») the customer no longer cancels alone: the driver may already be
-- at the shop or have paid. The customer calls the driver (the number is on the order), and the driver or
-- the administration cancels. Before buying starts the customer cancels as before.
-- Only additions: one rule changes in the customer's cancel, one new function for the driver.

-- 1. The customer's cancel: every state it had, except «shopping».
create or replace function private.cancel_customer_order(p_order_id uuid,p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid:=auth.uid(); v_status text; v_driver uuid; v_event bigint; v_drivers uuid[];
begin
  if p_reason is null or char_length(trim(p_reason)) not between 3 and 300 then raise exception 'A cancellation reason is required'; end if;
  select o.status::text, o.driver_id into v_status, v_driver from public.orders o where o.id=p_order_id and o.customer_id=v_actor for update;
  if not found then raise exception 'Customer order not found'; end if;
  if v_status = 'shopping' then raise exception 'The driver is buying this order: ask the driver to cancel it'; end if;
  if v_status not in ('requested','quoted','searching','accepted','assigned','awaiting_approval') then raise exception 'Order cannot be cancelled in its current state'; end if;
  select coalesce(array_agg(distinct d), '{}') into v_drivers from (
    select driver_id as d from public.order_offers where order_id=p_order_id and status in ('pending','accepted')
    union select v_driver where v_driver is not null
  ) x where d is not null;
  update public.order_offers set status='revoked',responded_at=coalesce(responded_at,now())
    where order_id=p_order_id and status in ('pending','accepted');
  update public.orders set status='cancelled',driver_id=null,purchase_amount_minor=null,purchase_approved_at=null where id=p_order_id;
  insert into public.order_events(order_id,actor_id,event_type,details)
  values(p_order_id,v_actor,'customer_cancelled',jsonb_build_object('reason',trim(p_reason),'previous_status',v_status))
  returning id into v_event;
  insert into public.notifications(recipient_id,order_id,source_event_id,event_type,title,body)
  select d,p_order_id,v_event,'customer_cancelled','أُلغي الطلب','ألغى العميل الطلب. ما عاد مطلوب منك تنفيذه.'
  from unnest(v_drivers) d
  on conflict(recipient_id,source_event_id) where source_event_id is not null do nothing;
end;
$$;

-- 2. The driver's cancel: only his own order, only while buying, only before a purchase amount is written.
create or replace function private.driver_cancel_order(p_order_id uuid,p_reason text)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid:=auth.uid(); v_status text; v_customer uuid; v_purchase bigint; v_store uuid; v_store_status text; v_released timestamptz;
  v_event bigint; v_others uuid[]; v_name text; v_no text; v_reason text;
begin
  if v_actor is null then raise exception 'Authentication required'; end if;
  v_reason := trim(coalesce(p_reason, ''));
  if char_length(v_reason) not between 5 and 300 then raise exception 'A cancellation reason is required'; end if;
  select o.status::text, o.customer_id, o.purchase_amount_minor::bigint, o.store_id, o.store_status::text, o.store_released_at
    into v_status, v_customer, v_purchase, v_store, v_store_status, v_released
    from public.orders o where o.id=p_order_id and o.driver_id=v_actor for update;
  if not found then raise exception 'Driver order not found'; end if;
  if v_status <> 'shopping' or v_purchase is not null then raise exception 'Order cannot be cancelled by the driver in its current state'; end if;
  v_no := left(p_order_id::text, 6);
  select coalesce(nullif(btrim(p.display_name), ''), 'سائق') into v_name from public.profiles p where p.id = v_actor;
  select coalesce(array_agg(distinct f.driver_id), '{}') into v_others
    from public.order_offers f where f.order_id=p_order_id and f.status in ('pending','accepted') and f.driver_id <> v_actor;
  update public.order_offers set status='revoked',responded_at=coalesce(responded_at,now())
    where order_id=p_order_id and status in ('pending','accepted');
  update public.orders set status='cancelled',driver_id=null,purchase_amount_minor=null,purchase_approved_at=null where id=p_order_id;
  -- the customer is told by the order-event notification (its words are added in section 3)
  insert into public.order_events(order_id,actor_id,event_type,details)
  values(p_order_id,v_actor,'driver_cancelled',jsonb_build_object('reason',v_reason,'previous_status',v_status,'driver_id',v_actor))
  returning id into v_event;
  -- the administrators, with the driver's name and his reason
  insert into public.notifications(recipient_id,order_id,source_event_id,event_type,title,body)
  select ur.user_id,p_order_id,v_event,'driver_cancelled','السائق ألغى طلب',
    left(coalesce(v_name, 'سائق') || ' ألغى الطلب #' || v_no || ' وهو عم يشتري. السبب: ' || v_reason, 300)
  from public.user_roles ur where ur.role = 'super_admin' and ur.user_id <> v_actor
  on conflict(recipient_id,source_event_id) where source_event_id is not null do nothing;
  -- another driver who still held an offer for it
  insert into public.notifications(recipient_id,order_id,source_event_id,event_type,title,body)
  select d,p_order_id,v_event,'driver_cancelled','أُلغي الطلب','انلغى الطلب. ما عاد مطلوب منك تنفيذه.'
  from unnest(v_others) d
  on conflict(recipient_id,source_event_id) where source_event_id is not null do nothing;
  -- the shop, if it could already see the order: stop preparing it
  if v_store is not null and v_store_status in ('new','preparing','ready') and v_released is not null then
    insert into public.notifications(recipient_id,order_id,source_event_id,event_type,title,body)
    select so.user_id,p_order_id,v_event,'store_order_cancelled','❌ انلغى الطلب #' || v_no,
      'السائق ألغى الطلب بطلب الزبون. وقّف تجهيزو. السبب: ' || left(v_reason, 120) || '.'
    from public.store_owners so where so.store_id = v_store
    on conflict(recipient_id,source_event_id) where source_event_id is not null do nothing;
  end if;
end;
$$;
revoke all on function private.driver_cancel_order(uuid,text) from public,anon;
grant execute on function private.driver_cancel_order(uuid,text) to authenticated;

create or replace function public.driver_cancel_order(p_order_id uuid,p_reason text) returns void
language sql security invoker set search_path = '' as $$ select private.driver_cancel_order($1,$2); $$;
revoke all on function public.driver_cancel_order(uuid,text) from public,anon;
grant execute on function public.driver_cancel_order(uuid,text) to authenticated;

-- 3. The customer's notification for it. The function that words every order notification is not replaced:
-- two lines are added to whatever version is running. If that version is not the expected one, nothing is
-- touched and the customer gets the general «تحديث على الطلب» notification instead.
do $do$
declare
  v_def text;
  a text := 'when ''admin_cancelled'' then ''تم إلغاء الطلب''';
  b text := 'when ''admin_cancelled'' then ''ألغت الإدارة الطلب.''';
begin
  if to_regprocedure('private.notify_order_event()') is null then
    raise notice 'cancel_while_buying: notify_order_event not found, the general notification is used';
    return;
  end if;
  v_def := pg_get_functiondef('private.notify_order_event()'::regprocedure);
  if position('driver_cancelled' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, a, ''))) / length(a) <> 1
     or (length(v_def) - length(replace(v_def, b, ''))) / length(b) <> 1 then
    raise notice 'cancel_while_buying: notify_order_event is not the expected version, the general notification is used';
    return;
  end if;
  v_def := replace(v_def, a, a || chr(10) || '    when ''driver_cancelled'' then ''تم إلغاء الطلب''');
  v_def := replace(v_def, b, b || chr(10) || '    when ''driver_cancelled'' then ''ألغى السائق طلبك بعد ما حكيتو. إذا ما طلبت الإلغاء، تواصل مع الدعم.''');
  execute v_def;
end
$do$;

-- 4. The driver's list of cancelled orders also dates the ones he cancelled himself.
create or replace function private.get_driver_cancelled_orders()
returns table(id uuid, request_text text, delivery_fee_minor bigint, created_at timestamptz, cancelled_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not exists(select 1 from public.driver_profiles where user_id=auth.uid()) then raise exception 'Driver access required'; end if;
  return query
    select o.id, o.request_text, o.delivery_fee_minor::bigint, o.created_at,
      (select max(e.created_at) from public.order_events e
        where e.order_id=o.id and e.event_type in ('customer_cancelled','admin_cancelled','driver_cancelled'))
    from public.orders o
    where o.status='cancelled'
      and exists(select 1 from public.order_offers f where f.order_id=o.id and f.driver_id=auth.uid() and f.status='revoked')
    order by 5 desc nulls last, o.created_at desc
    limit 50;
end;
$$;

notify pgrst, 'reload schema';
