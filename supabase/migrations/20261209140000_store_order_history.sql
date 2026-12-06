-- Order history for the store owner: finished orders (delivered, settled, cancelled or rejected) of his own stores,
-- newest first, up to 90 days back, paged with p_before. Same columns as store_list_orders (no customer address/phone).
create function public.store_order_history(p_before timestamptz default null, p_limit integer default 60)
returns table(
  order_id uuid, store_id uuid, store_name text, request_text text, status text, store_status text,
  prep_minutes smallint, price_minor bigint, created_at timestamptz, driver_name text, driver_phone text
) language sql stable security definer set search_path = '' as $$
  select o.id, o.store_id, s.name, o.request_text, o.status, o.store_status, o.store_prep_minutes, o.store_price_minor, o.created_at,
         null::text, null::text
  from public.orders o
  join public.stores s on s.id = o.store_id
  where o.store_id is not null
    and o.delivery_quote_set_at is not null
    and (o.status in ('delivered', 'settled', 'cancelled') or o.store_status = 'rejected')
    and o.created_at > now() - interval '90 days'
    and (p_before is null or o.created_at < p_before)
    and exists (select 1 from public.store_owners so where so.store_id = o.store_id and so.user_id = auth.uid())
  order by o.created_at desc
  limit least(greatest(coalesce(p_limit, 60), 1), 100)
$$;
revoke all on function public.store_order_history(timestamptz, integer) from public, anon;
grant execute on function public.store_order_history(timestamptz, integer) to authenticated;
