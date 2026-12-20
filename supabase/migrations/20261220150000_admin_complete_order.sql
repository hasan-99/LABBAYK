-- The administration finishes an order that is still with a driver, at whatever step it stopped (accepted,
-- shopping, bought, on the way): after talking to the driver it types what the purchase cost and what the
-- driver collected from the customer, and the order closes exactly as if the driver had confirmed delivery
-- (same delivered state, same cash record, counted for the driver who holds the order).
-- An order with an open report keeps its own path (admin_confirm_disputed_order_delivery).
-- Returns 'done', or 'already' when the order was delivered meanwhile.
create or replace function public.admin_complete_order(
  p_order_id uuid, p_purchase_amount_minor bigint, p_cash_collected_minor bigint, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
  v_note text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_purchase_amount_minor is null or p_purchase_amount_minor not between 0 and 100000000 then
    raise exception 'Invalid purchase amount';
  end if;
  if p_cash_collected_minor is null or p_cash_collected_minor not between 0 and 100000000 then
    raise exception 'Invalid collected amount';
  end if;
  if pg_catalog.char_length(coalesce(v_note, '')) > 400 then raise exception 'Note is too long'; end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status in ('delivered', 'settled') then return 'already'; end if;
  if v_order.driver_id is null then raise exception 'Order has no driver'; end if;
  if v_order.status not in ('accepted', 'assigned', 'shopping', 'awaiting_approval', 'purchased', 'delivering') then
    raise exception 'Order cannot be completed in this state';
  end if;
  if exists (
    select 1 from public.cash_settlements s
    where s.order_id = v_order.id
      and not exists (select 1 from public.cash_settlement_reversals r where r.settlement_id = s.id)
  ) then raise exception 'Order already has an active settlement'; end if;

  update public.orders
    set purchase_amount_minor = p_purchase_amount_minor,
        purchase_approved_at = coalesce(purchase_approved_at, now()),
        purchased_at = coalesce(purchased_at, now()),
        status = 'delivered', delivered_at = now(),
        cash_collected_minor = p_cash_collected_minor,
        delivery_note = coalesce(v_note, delivery_note),
        delivery_code_hash = null, delivery_code_expires_at = null
    where id = v_order.id;

  -- A shop that answers its own orders no longer waits for this one.
  begin
    update public.orders set store_status = 'picked'
      where id = v_order.id and store_status in ('new', 'preparing', 'ready');
  exception when undefined_column then null;
  end;

  insert into public.order_events(order_id, actor_id, event_type, details)
    values (v_order.id, v_actor, 'delivery_confirmed', jsonb_build_object(
      'admin_confirmed', true, 'admin_completed', true, 'status_before', v_order.status,
      'purchase_amount_minor', p_purchase_amount_minor,
      'delivery_fee_minor', v_order.delivery_fee_minor,
      'cash_collected_minor', p_cash_collected_minor,
      'note', v_note));

  if v_order.commission_rate_basis_points is not null then
    perform private.settle_order_cash(v_order.id, gen_random_uuid(), v_actor);
  end if;

  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
    values (v_actor, 'admin_complete_order', 'order', v_order.id::text,
      pg_catalog.left('أكملت الإدارة الطلب' || coalesce(' — ' || v_note, ''), 500),
      jsonb_build_object('status', v_order.status, 'purchase_amount_minor', v_order.purchase_amount_minor),
      jsonb_build_object('status', 'delivered', 'purchase_amount_minor', p_purchase_amount_minor, 'cash_collected_minor', p_cash_collected_minor));
  return 'done';
end;
$$;
revoke all on function public.admin_complete_order(uuid, bigint, bigint, text) from public, anon;
grant execute on function public.admin_complete_order(uuid, bigint, bigint, text) to authenticated;
notify pgrst, 'reload schema';
