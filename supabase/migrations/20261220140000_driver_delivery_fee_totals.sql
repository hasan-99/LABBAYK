-- The administration's money page shows, for every driver, the delivery fees of the orders the driver
-- delivered: the full fee as the customer paid it (a welcome-gift order counts as 0). No commission and no
-- split are shown; the administration settles the split with drivers outside the app.
-- Nothing is removed: the commission records keep being written as before.
--
-- Returns {today_start, week_start, drivers: [{driver_id, name, today_orders, today_gifts, today_fee,
--   week_orders, week_gifts, week_fee, all_orders, all_gifts, all_fee}]}.
-- "Today" starts at midnight in Damascus; "week" is today and the six days before it.
create or replace function public.admin_driver_delivery_fees()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today timestamptz := date_trunc('day', now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus';
  v_week timestamptz;
  v_drivers jsonb;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  v_week := v_today - interval '6 days';
  with delivered as (
    select o.driver_id, o.delivered_at,
           greatest(0, coalesce(o.delivery_fee_minor, 0) - greatest(0, coalesce(o.loyalty_discount_minor, 0))) as fee,
           (coalesce(o.delivery_fee_minor, 0) > 0
            and coalesce(o.loyalty_discount_minor, 0) >= coalesce(o.delivery_fee_minor, 0)) as gift
    from public.orders o
    where o.driver_id is not null and o.status in ('delivered', 'settled') and o.delivered_at is not null
  ), totals as (
    select d.driver_id,
      count(*) filter (where d.delivered_at >= v_today) as today_orders,
      count(*) filter (where d.delivered_at >= v_today and d.gift) as today_gifts,
      coalesce(sum(d.fee) filter (where d.delivered_at >= v_today), 0) as today_fee,
      count(*) filter (where d.delivered_at >= v_week) as week_orders,
      count(*) filter (where d.delivered_at >= v_week and d.gift) as week_gifts,
      coalesce(sum(d.fee) filter (where d.delivered_at >= v_week), 0) as week_fee,
      count(*) as all_orders,
      count(*) filter (where d.gift) as all_gifts,
      coalesce(sum(d.fee), 0) as all_fee
    from delivered d group by d.driver_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'driver_id', t.driver_id,
      'name', coalesce(nullif(btrim(p.display_name), ''), 'سائق'),
      'today_orders', t.today_orders, 'today_gifts', t.today_gifts, 'today_fee', t.today_fee,
      'week_orders', t.week_orders, 'week_gifts', t.week_gifts, 'week_fee', t.week_fee,
      'all_orders', t.all_orders, 'all_gifts', t.all_gifts, 'all_fee', t.all_fee)
      order by t.all_fee desc, t.driver_id), '[]'::jsonb)
    into v_drivers
  from totals t left join public.profiles p on p.id = t.driver_id;
  return jsonb_build_object('today_start', v_today, 'week_start', v_week, 'drivers', v_drivers);
end;
$$;
revoke all on function public.admin_driver_delivery_fees() from public, anon;
grant execute on function public.admin_driver_delivery_fees() to authenticated;
