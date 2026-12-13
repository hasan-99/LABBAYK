-- Faster and more accurate reads for the store-owner app.
--   store_owner_catalog(): the owner's stores, their menu and the owner's phone per store in ONE request.
--     Before: the app first read store_owners, then stores and store_items with those ids (two round trips
--     in a row), which on a weak connection doubled the wait before the first screen.
--   store_sales_summary(p_today_start, p_week_start): the totals shown on the history tab («اليوم» and
--     «آخر 7 أيام»), counted on the server. Before, the app summed only the last 60 loaded orders, so a busy
--     week showed too little. The app passes the start of the owner's day so "today" means the same as before.
-- Both read only the stores linked to the caller (auth.uid()). The app keeps working without them (it falls
-- back to the old reads) until this file is applied.
-- This file is a proposal to apply by hand; it has not been run against any live Supabase project.

begin;

create or replace function public.store_owner_catalog()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select so.store_id, so.phone from public.store_owners so where so.user_id = auth.uid()
  )
  select jsonb_build_object(
    'stores', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'kind', s.kind, 'area', s.area, 'open_hour', s.open_hour,
        'close_hour', s.close_hour, 'logo_path', s.logo_path, 'paused_until', s.paused_until
      ) order by s.created_at)
      from public.stores s where s.id in (select store_id from mine)
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'store_id', i.store_id, 'category', i.category, 'name', i.name, 'unit', i.unit,
        'description', i.description, 'emoji', i.emoji, 'image_path', i.image_path, 'sort_order', i.sort_order,
        'sold_out_until', i.sold_out_until, 'fixed_price_minor', i.fixed_price_minor
      ) order by i.sort_order, i.created_at)
      from public.store_items i where i.store_id in (select store_id from mine)
    ), '[]'::jsonb),
    'phones', coalesce((select jsonb_object_agg(m.store_id, m.phone) from mine m), '{}'::jsonb)
  )
$$;
revoke all on function public.store_owner_catalog() from public, anon;
grant execute on function public.store_owner_catalog() to authenticated;

-- Same rules as store_order_history: an order counts as a sale for the shop once the driver paid for it,
-- dated when the driver picked it up (or when it was created, for older orders without that event).
create or replace function public.store_sales_summary(p_today_start timestamptz, p_week_start timestamptz)
returns table(today_total bigint, today_count integer, week_total bigint, week_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  with sales as (
    select o.store_price_minor as price, coalesce(picked.created_at, o.created_at) as at
    from public.orders o
    left join lateral (
      select e.created_at from public.order_events e
      where e.order_id = o.id and e.event_type = 'store_picked'
      order by e.created_at desc limit 1
    ) picked on true
    where o.store_id is not null
      and o.store_released_at is not null
      and o.store_price_minor is not null
      and o.store_status is distinct from 'rejected'
      and (o.store_status = 'picked' or o.status in ('purchased', 'delivering', 'delivered', 'settled'))
      and o.created_at > least(p_today_start, p_week_start) - interval '14 days'
      and exists (select 1 from public.store_owners so where so.store_id = o.store_id and so.user_id = auth.uid())
  )
  select
    coalesce(sum(price) filter (where at >= p_today_start), 0)::bigint,
    count(*) filter (where at >= p_today_start)::integer,
    coalesce(sum(price) filter (where at >= p_week_start), 0)::bigint,
    count(*) filter (where at >= p_week_start)::integer
  from sales
  where at >= least(p_today_start, p_week_start)
$$;
revoke all on function public.store_sales_summary(timestamptz, timestamptz) from public, anon;
grant execute on function public.store_sales_summary(timestamptz, timestamptz) to authenticated;

commit;
