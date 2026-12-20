-- The administration carries on an order on the driver's behalf, from the step where it stopped (the driver has
-- no internet, or the app is stuck): one call does the driver's next step, exactly as the driver's own button
-- would, by running the driver's own function as that driver. So every rule, record and customer message of
-- that step stays the same, and the order still counts for the driver who holds it.
--   accepted / assigned  -> shopping   (a shop that prepares its own orders: collected -> on the way)
--   shopping             -> purchased  (p_amount_minor = what the purchase cost)
--   purchased            -> delivering
--   delivering           -> delivered  (p_amount_minor = what the driver collected from the customer)
-- Returns the order's status after the step.
create or replace function public.admin_step_order_for_driver(
  p_order_id uuid, p_amount_minor bigint default null, p_note text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := auth.uid();
  v_order public.orders%rowtype;
  v_sub text := pg_catalog.current_setting('request.jwt.claim.sub', true);
  v_claims text := pg_catalog.current_setting('request.jwt.claims', true);
  v_step text;
  v_after text;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.driver_id is null then raise exception 'Order has no driver'; end if;
  if v_order.status not in ('accepted', 'assigned', 'shopping', 'purchased', 'delivering') then
    raise exception 'Order cannot be continued in this state';
  end if;
  if v_order.status in ('shopping', 'delivering')
    and (p_amount_minor is null or p_amount_minor not between 0 and 100000000) then
    raise exception 'Amount is required';
  end if;

  -- Run the step as the driver who holds the order (for this transaction only).
  perform pg_catalog.set_config('request.jwt.claim.sub', v_order.driver_id::text, true);
  perform pg_catalog.set_config('request.jwt.claims',
    (coalesce(nullif(v_claims, ''), '{}')::jsonb || pg_catalog.jsonb_build_object('sub', v_order.driver_id::text))::text, true);

  if v_order.status in ('accepted', 'assigned') then
    if v_order.store_id is not null and v_order.store_status in ('new', 'preparing', 'ready') then
      v_step := 'collect_from_store';
      perform public.driver_collect_store_order(p_order_id);
    else
      v_step := 'start_shopping';
      perform public.start_order_shopping(p_order_id);
    end if;
  elsif v_order.status = 'shopping' then
    v_step := 'purchase';
    perform public.complete_order_purchase(p_order_id, p_amount_minor);
  elsif v_order.status = 'purchased' then
    v_step := 'start_delivery';
    perform public.start_order_delivery(p_order_id);
  else
    v_step := 'deliver';
    perform public.confirm_order_delivered(p_order_id, p_amount_minor, nullif(pg_catalog.btrim(coalesce(p_note, '')), ''));
  end if;

  -- Back to the administrator.
  perform pg_catalog.set_config('request.jwt.claim.sub', coalesce(v_sub, ''), true);
  perform pg_catalog.set_config('request.jwt.claims', coalesce(v_claims, ''), true);

  select status into v_after from public.orders where id = p_order_id;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
    values (v_admin, 'admin_step_order_for_driver', 'order', p_order_id::text, 'خطوة عن السائق: ' || v_step,
      pg_catalog.jsonb_build_object('status', v_order.status, 'driver_id', v_order.driver_id),
      pg_catalog.jsonb_build_object('status', v_after, 'step', v_step, 'amount_minor', p_amount_minor));
  return v_after;
end;
$$;
revoke all on function public.admin_step_order_for_driver(uuid, bigint, text) from public, anon;
grant execute on function public.admin_step_order_for_driver(uuid, bigint, text) to authenticated;
notify pgrst, 'reload schema';
