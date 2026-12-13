-- Driver history in pages.
--
-- The driver app loaded the newest 100 delivered orders at once and added up «اليوم / هذا الأسبوع /
-- الكل» from them, so «الكل» stopped at 100 orders. The app now loads 30 orders at a time and asks the
-- server for the totals here. Same rules as the app: the driver's own orders in delivered or settled
-- status, dated by delivered_at. Runs as the caller, so the orders row security still applies.

begin;

-- Serves both the paged list (newest delivered first) and these totals.
create index if not exists orders_driver_delivered_idx
  on public.orders (driver_id, delivered_at desc, id desc)
  where delivered_at is not null;

create or replace function public.driver_history_summary(p_today_start timestamptz, p_week_start timestamptz)
returns table (
  today_count bigint, today_fees bigint, today_cash bigint, today_cash_count bigint,
  week_count bigint, week_fees bigint, week_cash bigint, week_cash_count bigint,
  all_count bigint, all_fees bigint, all_cash bigint, all_cash_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    count(*) filter (where o.delivered_at >= p_today_start),
    coalesce(sum(o.delivery_fee_minor) filter (where o.delivered_at >= p_today_start), 0)::bigint,
    coalesce(sum(o.cash_collected_minor) filter (where o.delivered_at >= p_today_start), 0)::bigint,
    count(o.cash_collected_minor) filter (where o.delivered_at >= p_today_start),
    count(*) filter (where o.delivered_at >= p_week_start),
    coalesce(sum(o.delivery_fee_minor) filter (where o.delivered_at >= p_week_start), 0)::bigint,
    coalesce(sum(o.cash_collected_minor) filter (where o.delivered_at >= p_week_start), 0)::bigint,
    count(o.cash_collected_minor) filter (where o.delivered_at >= p_week_start),
    count(*),
    coalesce(sum(o.delivery_fee_minor), 0)::bigint,
    coalesce(sum(o.cash_collected_minor), 0)::bigint,
    count(o.cash_collected_minor)
  from public.orders as o
  where o.driver_id = auth.uid()
    and o.status in ('delivered', 'settled')
    and o.delivered_at is not null;
$$;

revoke all on function public.driver_history_summary(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.driver_history_summary(timestamptz, timestamptz) to authenticated;

comment on function public.driver_history_summary(timestamptz, timestamptz) is
  'Delivered orders, delivery fees and cash collected for the calling driver: today, this week and all time.';

commit;
