-- The driver types what he paid the shop when he collects an order the shop's owner accepted.
--
-- Before: one press recorded the shop's own price as the purchase amount. A shop that forgot to add something
-- the customer asked for in a note (a drink, say) left the order with the wrong amount.
-- Now: the driver's collect step carries the amount he paid, and that is what the order keeps. The shop's price
-- stays on the order beside it (store_price_minor), and both are written on the pickup event.
-- Kept working: an app from before this change sends no amount, and the shop's price is used as before.
--               The shop's own «سلّمتو للسائق» press is unchanged.
-- Replaced: private.store_order_collected (one more argument), public.my_store_hand_order,
--           public.driver_collect_store_order (one more argument), public.admin_step_order_for_driver.

drop function if exists public.driver_collect_store_order(uuid);
drop function if exists private.store_order_collected(uuid, text);

create function private.store_order_collected(p_order_id uuid, p_by text, p_amount_minor bigint default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_order public.orders%rowtype; v_store text; v_driver text; v_event bigint; v_no text; v_paid bigint;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.store_id is null then raise exception 'Store order not found'; end if;
  if p_by = 'store' then
    if not private.is_store_manager(v_order.store_id) then raise exception 'Store owner access required'; end if;
  elsif v_order.driver_id is distinct from v_actor then
    raise exception 'Assigned order not found';
  elsif not exists (select 1 from public.driver_profiles where user_id = v_actor and review_status = 'approved') then
    raise exception 'Approved driver required';
  end if;
  -- a repeated press, or the other side pressed first
  if v_order.store_status = 'picked' and v_order.status in ('purchased', 'delivering', 'delivered', 'settled') then return 'collected'; end if;
  if v_order.store_status not in ('preparing', 'ready') or v_order.store_price_minor is null then
    raise exception 'Order is not being prepared';
  end if;
  if v_order.driver_id is null or v_order.status not in ('accepted', 'assigned', 'shopping') then
    raise exception 'No driver has this order yet';
  end if;
  if p_amount_minor is not null and p_amount_minor not between 1 and 100000000 then raise exception 'Invalid purchase amount'; end if;
  -- what the driver says he paid; without it (the shop pressed, or an app from before this change) the shop's own price
  v_paid := coalesce(p_amount_minor, v_order.store_price_minor);
  update public.orders set purchase_amount_minor = v_paid, purchase_approved_at = now(), purchased_at = now(),
    status = 'delivering', store_status = 'picked', store_ready_at = coalesce(store_ready_at, now())
    where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_order.driver_id, 'purchase_completed', jsonb_build_object('purchase_amount_minor', v_paid));
  insert into public.order_events(order_id, actor_id, event_type, details)
    values (p_order_id, v_actor, 'store_picked', jsonb_build_object(
      'store_id', v_order.store_id, 'price_minor', v_order.store_price_minor, 'paid_minor', v_paid, 'confirmed_by', p_by))
    returning id into v_event;
  -- the driver is the one on the road, whoever pressed
  insert into public.order_events(order_id, actor_id, event_type) values (p_order_id, v_order.driver_id, 'delivery_started');

  select coalesce(s.name, 'المحل') into v_store from public.stores s where s.id = v_order.store_id;
  v_store := coalesce(v_store, 'المحل');
  v_no := left(p_order_id::text, 6);
  if p_by = 'store' then
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      values (v_order.driver_id, p_order_id, v_event, 'store_handed', 'المحل سلّمك الطلب',
        v_store || ' سجّل إنو سلّمك الطلب #' || v_no || ' وقبض ' || private.store_money(v_order.store_price_minor) || '. وصّلو للزبون.')
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  else
    select coalesce(nullif(btrim(p.display_name), ''), 'السائق') into v_driver from public.profiles p where p.id = v_order.driver_id;
    insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
      select m.user_id, p_order_id, v_event, 'store_collected', 'السائق استلم الطلب',
        coalesce(v_driver, 'السائق') || ' استلم الطلب #' || v_no || ' ودفع ' || private.store_money(v_paid) || '.'
      from public.store_managers m where m.store_id = v_order.store_id
      on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  end if;
  return 'collected';
end;
$$;
revoke all on function private.store_order_collected(uuid, text, bigint) from public, anon, authenticated;

create or replace function public.my_store_hand_order(p_order_id uuid)
returns text language sql security definer set search_path = '' as $$ select private.store_order_collected(p_order_id, 'store', null) $$;
revoke all on function public.my_store_hand_order(uuid) from public, anon;
grant execute on function public.my_store_hand_order(uuid) to authenticated;

create function public.driver_collect_store_order(p_order_id uuid, p_amount_minor bigint default null)
returns text language sql security definer set search_path = '' as $$ select private.store_order_collected(p_order_id, 'driver', p_amount_minor) $$;
revoke all on function public.driver_collect_store_order(uuid, bigint) from public, anon;
grant execute on function public.driver_collect_store_order(uuid, bigint) to authenticated;

-- the administration's «كمّل الخطوة عن السائق»: the collect step passes the amount too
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
      perform public.driver_collect_store_order(p_order_id, p_amount_minor);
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
