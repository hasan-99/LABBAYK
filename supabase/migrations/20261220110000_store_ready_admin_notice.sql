-- When a shop marks an order ready, tell the admins too (an ordinary notice, no ring).
-- The driver's notice stays as it was.
create or replace function public.my_store_mark_order_ready(p_order_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.orders%rowtype; v_store text; v_driver text; v_event bigint; v_no text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.store_id is null or not private.is_store_manager(v_order.store_id) then
    raise exception 'Store owner access required';
  end if;
  if v_order.store_status in ('ready', 'picked') then return v_order.store_status; end if; -- a repeated press
  if v_order.store_status is distinct from 'preparing' or v_order.status not in ('searching', 'accepted', 'assigned', 'shopping') then
    raise exception 'Order is not being prepared';
  end if;
  update public.orders set store_status = 'ready', store_ready_at = now() where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_actor, 'store_ready', jsonb_build_object('store_id', v_order.store_id))
    returning id into v_event;
  select coalesce(s.name, 'المحل') into v_store from public.stores s where s.id = v_order.store_id;
  v_store := coalesce(v_store, 'المحل');
  v_no := left(p_order_id::text, 6);
  if v_order.driver_id is not null then
    select nullif(btrim(p.display_name), '') into v_driver from public.profiles p where p.id = v_order.driver_id;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      values (v_order.driver_id, p_order_id, v_event, 'store_ready', 'الطلب جاهز عند المحل',
        'الطلب #' || v_no || ' جاهز عند ' || v_store || '. استلمو وادفع ' || private.store_money(v_order.store_price_minor) || '.')
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  end if;
  insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select ur.user_id, p_order_id, v_event, 'store_ready_admin', 'الطلب جاهز عند المحل',
      'الطلب #' || v_no || ' جاهز عند ' || v_store ||
        case when v_order.driver_id is null then ' ولسا ما في سائق.'
             else '. السائق: ' || coalesce(v_driver, 'بدون اسم') || '.' end
    from public.user_roles ur
    where ur.role = 'super_admin' and ur.user_id is distinct from v_actor
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  return 'ready';
end;
$$;
revoke all on function public.my_store_mark_order_ready(uuid) from public, anon;
grant execute on function public.my_store_mark_order_ready(uuid) to authenticated;
