-- Store orders: two fixes found while walking the order flow end to end.
--
-- 1. The customer's and driver's phones showed "تحديث على الطلب" for store events.
--    The generic order notification fired first for store_accepted / store_rejected / store_ready /
--    store_item_added / store_picked and sent its push with the generic text; the store's own notification
--    then only replaced the text in the in-app inbox (the push had already gone). These events are now left
--    to the store notifications alone, which already cover the customer, the driver and the admins, so the
--    push carries the real text ("المحل عم يجهّز طلبك", "طلبك جاهز", "السائق استلم طلبك", ...).
--
-- 2. public.store_mark_order_picked had two definitions in the repository (the driver's pickup in
--    20261207094759 and an older shop-side one in 20261207100000, which sorts later by name). The app calls
--    it as the driver: the driver pays the store invoice and confirms pickup. This puts the driver's version
--    back, whichever one is live now (unchanged from 20261207094759).
--
-- Safe to run more than once.

drop trigger if exists order_event_notification on public.order_events;
create trigger order_event_notification after insert on public.order_events
  for each row when (new.event_type not in (
    'no_driver_response', 'customer_wait_notice',
    'order_delay_driver_shopping', 'order_delay_admin_shopping',
    'order_delay_driver_delivery', 'order_delay_admin_delivery',
    'store_unanswered',
    'store_accepted', 'store_rejected', 'store_ready', 'store_item_added', 'store_picked'
  ))
  execute function private.notify_order_event();

create or replace function public.store_mark_order_picked(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
begin
  select * into v_order
  from public.orders
  where id = p_order_id and driver_id = v_actor and store_id is not null
  for update;

  if not found then raise exception 'Assigned store order not found'; end if;
  if not exists (
    select 1 from public.driver_profiles dp
    where dp.user_id = v_actor and dp.review_status = 'approved'
  ) then raise exception 'Approved driver required'; end if;

  -- Safe retry if the first response was lost after the transaction committed.
  if v_order.store_status = 'picked' and v_order.status in ('purchased', 'delivering', 'delivered', 'settled') then
    return;
  end if;
  -- Recover orders marked picked by the previous shop-side button before this migration.
  if v_order.store_status = 'picked' and v_order.status = 'shopping' then
    perform private.confirm_order_purchase(p_order_id);
    return;
  end if;

  if v_order.store_status is distinct from 'ready' then raise exception 'Store order is not ready'; end if;
  if v_order.status <> 'shopping' then raise exception 'Order is not being shopped'; end if;
  if v_order.store_price_minor is null or v_order.purchase_amount_minor is distinct from v_order.store_price_minor then
    raise exception 'Purchase amount must match the store invoice';
  end if;

  -- Keep the existing purchase audit/notification and make the shop handoff atomic.
  perform private.confirm_order_purchase(p_order_id);
  update public.orders set store_status = 'picked' where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
  values (p_order_id, v_actor, 'store_picked', jsonb_build_object(
    'store_id', v_order.store_id,
    'price_minor', v_order.store_price_minor
  ));
end;
$$;
revoke all on function public.store_mark_order_picked(uuid) from public, anon;
grant execute on function public.store_mark_order_picked(uuid) to authenticated;
