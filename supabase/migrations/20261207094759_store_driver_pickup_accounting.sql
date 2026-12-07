-- Store workflow: the shop only prepares and marks ready. The assigned driver
-- confirms payment/pickup; that handoff completes the shop sale immediately.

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

-- A dedicated notification tells the customer that the driver picked up from
-- the named shop and tells the owner that this sale is now counted.
create or replace function private.notify_store_order_picked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_store_name text;
  v_no text;
  v_price text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null or v_order.store_status <> 'picked' then return new; end if;

  select s.name into v_store_name from public.stores s where s.id = v_order.store_id;
  v_no := left(v_order.id::text, 6);
  v_price := to_char(v_order.store_price_minor, 'FM999,999,999');

  insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
  select target.recipient_id, new.order_id, new.id, target.event_type, target.title, target.body
  from (
    select v_order.customer_id as recipient_id, 'store_picked'::text as event_type,
      'السائق استلم طلبك'::text as title,
      'استلم السائق طلبك من ' || coalesce(v_store_name, 'المحل') || '، وعم يوصله لعندك.'::text as body
    union
    select so.user_id, 'store_sale_counted', 'السائق استلم الطلب · انحسب المبيع',
      'استلم السائق الطلب #' || v_no || ' من ' || coalesce(v_store_name, 'المحل') || '. انحسب مبيعك ' || coalesce(v_price, '0') || ' ل.س.'
    from public.store_owners so where so.store_id = v_order.store_id
    union
    select ur.user_id, 'store_picked_admin', 'السائق استلم طلب محل',
      'استلم السائق الطلب #' || v_no || ' من ' || coalesce(v_store_name, 'المحل') || '.'
    from public.user_roles ur where ur.role = 'super_admin'
  ) target
  where target.recipient_id is not null
  on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  return new;
end;
$$;
revoke all on function private.notify_store_order_picked() from public, anon, authenticated;

drop trigger if exists store_order_picked_notification on public.order_events;
create trigger store_order_picked_notification
after insert on public.order_events
for each row when (new.event_type = 'store_picked')
execute function private.notify_store_order_picked();

-- The generic event notifier would create a duplicate, non-store-specific alert.
drop trigger if exists order_event_notification on public.order_events;
create trigger order_event_notification after insert on public.order_events
  for each row when (new.event_type not in (
    'no_driver_response', 'customer_wait_notice',
    'order_delay_driver_shopping', 'order_delay_admin_shopping',
    'order_delay_driver_delivery', 'order_delay_admin_delivery',
    'store_unanswered', 'store_picked'
  ))
  execute function private.notify_order_event();

-- Include handoffs in the shop's history, totals and order count as soon as the
-- driver confirms pickup, even though customer delivery is still in progress.
create or replace function public.store_order_history(p_before timestamptz default null, p_limit integer default 60)
returns table(
  order_id uuid, store_id uuid, store_name text, request_text text, status text, store_status text,
  prep_minutes smallint, price_minor bigint, created_at timestamptz, driver_name text, driver_phone text
) language sql stable security definer set search_path = '' as $$
  select o.id, o.store_id, s.name, o.request_text, o.status, o.store_status, o.store_prep_minutes, o.store_price_minor, coalesce(picked.created_at, o.created_at),
         null::text, null::text
  from public.orders o
  join public.stores s on s.id = o.store_id
  left join lateral (
    select e.created_at from public.order_events e
    where e.order_id = o.id and e.event_type = 'store_picked'
    order by e.created_at desc limit 1
  ) picked on true
  where o.store_id is not null
    and (o.status in ('delivered', 'settled', 'cancelled') or o.store_status in ('picked', 'rejected'))
    and coalesce(picked.created_at, o.created_at) > now() - interval '90 days'
    and (p_before is null or coalesce(picked.created_at, o.created_at) < p_before)
    and exists (select 1 from public.store_owners so where so.store_id = o.store_id and so.user_id = auth.uid())
  order by coalesce(picked.created_at, o.created_at) desc
  limit least(greatest(coalesce(p_limit, 60), 1), 100)
$$;
revoke all on function public.store_order_history(timestamptz, integer) from public, anon;
grant execute on function public.store_order_history(timestamptz, integer) to authenticated;
