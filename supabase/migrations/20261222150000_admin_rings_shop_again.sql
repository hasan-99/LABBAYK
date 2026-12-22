-- «تذكير» on the administration's order page: while an order waits on its shop, an administrator can ring
-- the shop owner's phone again at once, instead of waiting for the automatic ring.
-- The ring is the same notification the automatic reminder sends (same type, title and wording).
-- At most once a minute per order, and each press is written to the administrators' activity log.

alter table public.orders add column if not exists store_admin_rung_at timestamptz;

create or replace function public.admin_ring_store_order(p_order_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order record; v_store text; v_event bigint; v_minutes integer; v_no text; v_count integer;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  select o.store_id, o.store_status, o.status, o.driver_id, o.store_sent_at, o.store_admin_rung_at
    into v_order from public.orders o where o.id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.store_id is null or v_order.store_status is distinct from 'new' or v_order.status <> 'quoted' or v_order.driver_id is not null then
    raise exception 'Order is not waiting for the store';
  end if;
  -- pressed again too soon: nothing is sent, the answer says how long to wait
  if v_order.store_admin_rung_at is not null and v_order.store_admin_rung_at > now() - interval '55 seconds' then
    return jsonb_build_object('rung', false, 'recipients', 0,
      'wait_seconds', greatest(1, ceil(extract(epoch from v_order.store_admin_rung_at + interval '60 seconds' - now()))::integer));
  end if;
  select count(m.user_id) into v_count from public.store_managers m where m.store_id = v_order.store_id;
  -- no account is linked to the shop: there is no phone to ring
  if v_count = 0 then return jsonb_build_object('rung', false, 'recipients', 0, 'wait_seconds', 0); end if;

  select s.name into v_store from public.stores s where s.id = v_order.store_id;
  v_store := coalesce(v_store, 'المحل');
  v_minutes := greatest(1, floor(extract(epoch from now() - coalesce(v_order.store_sent_at, now())) / 60)::integer);
  v_no := left(p_order_id::text, 6);
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_actor, 'store_unanswered', jsonb_build_object('store_id', v_order.store_id, 'minutes', v_minutes, 'by_admin', true))
    returning id into v_event;
  insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
    select m.user_id, p_order_id, v_event, 'store_unanswered', '🔔 طلب ناطر ردّك',
      'الطلب #' || v_no || ' ناطر ردّك من ' || v_minutes || ' دقيقة. اقبلو أو ارفضو.'
    from public.store_managers m where m.store_id = v_order.store_id
    on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  -- the automatic ring counts from this one, so the phone is not rung twice in a row
  update public.orders set store_admin_rung_at = now(), store_last_nag_at = now() where id = p_order_id;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, after_data)
    values (v_actor, 'ring_store_order', 'order', p_order_id::text, 'تذكير المحل: ' || v_store,
      jsonb_build_object('store_id', v_order.store_id, 'minutes', v_minutes));
  return jsonb_build_object('rung', true, 'recipients', v_count, 'wait_seconds', 60);
end;
$$;
revoke all on function public.admin_ring_store_order(uuid) from public, anon;
grant execute on function public.admin_ring_store_order(uuid) to authenticated;

notify pgrst, 'reload schema';
