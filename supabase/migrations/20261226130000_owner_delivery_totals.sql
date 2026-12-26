-- The owner's statistics page, the simple totals: of the delivered orders, how many went with free
-- delivery and how many paid a delivery fee, what the free ones would have cost, what the paid ones
-- brought in, and how many customers signed up and ordered.
--
-- Read-only: it changes no row. p_from null = from the first order of the app.
-- Same rules as owner_delivery_analytics: local delivery days (Damascus), only settled and unreversed
-- orders, without the archive.
--   free  = the customer paid nothing for delivery (welcome gift, personal gift, or a full discount).
--           Its cost is the full fee the administration set for the order.
--   paid  = the customer paid some delivery fee. Its money is the fee after any discount, which is
--           what the customer owed for delivery.
-- An order an admin wrote down for a phone caller counts as an order, never as a customer.
--
-- Safe to run more than once.

-- The same column 20261226120000_admin_phone_order.sql adds, so the two files run in either order.
alter table public.orders add column if not exists phone_order boolean not null default false;

create or replace function public.owner_delivery_totals(p_from date default null, p_to date default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Damascus')::date;
  v_to date := least(coalesce(p_to, v_today), v_today);
begin
  if not private.is_app_owner(auth.uid()) then
    raise exception 'Owner only' using errcode = '42501';
  end if;
  if p_from is not null and p_from > v_to then
    raise exception 'Invalid period' using errcode = '22023';
  end if;
  return (
    with done as (
      select o.id, o.delivered_at,
        case when o.phone_order then null else o.customer_id end as customer_id,
        (o.delivered_at at time zone 'Asia/Damascus')::date as day,
        s.delivery_fee_minor as fee,
        s.delivery_fee_minor - least(s.delivery_fee_minor, s.loyalty_discount_minor) as paid
      from public.orders o join public.cash_settlements s on s.order_id = o.id
      where o.status = 'settled' and o.delivered_at is not null
        and not exists (select from public.cash_settlement_reversals r where r.settlement_id = s.id)
        and not exists (select from private.admin_order_archive a where a.order_id = o.id)
    ), ranked as (
      select d.*, row_number() over (partition by d.customer_id order by d.delivered_at, d.id) as seq
      from done d
    ), period as (
      select * from ranked where day <= v_to and (p_from is null or day >= p_from)
    ), customers as (
      -- Accounts that are customers only: drivers and admins are staff.
      select r.user_id, (min(r.created_at) at time zone 'Asia/Damascus')::date as day
      from public.user_roles r
      where r.role = 'customer' and not exists (
        select from public.user_roles x where x.user_id = r.user_id and x.role <> 'customer')
      group by r.user_id
    )
    select jsonb_build_object(
      'first_day', (select min(day) from done),
      'free_orders', count(*) filter (where p.paid = 0),
      'free_cost', coalesce(sum(p.fee) filter (where p.paid = 0), 0),
      'paid_orders', count(*) filter (where p.paid > 0),
      'paid_total', coalesce(sum(p.paid) filter (where p.paid > 0), 0),
      'free_customers', count(distinct p.customer_id) filter (where p.paid = 0),
      'paid_customers', count(distinct p.customer_id) filter (where p.paid > 0),
      'ordered', count(distinct p.customer_id),
      'fresh', count(distinct p.customer_id) filter (where p.seq = 1),
      'returning', count(distinct p.customer_id) filter (where p.seq > 1),
      'registered', (select count(*) from customers c where c.day <= v_to and (p_from is null or c.day >= p_from)),
      'never', (select count(*) from customers c
        where not exists (select from done d where d.customer_id = c.user_id))
    ) from period p
  );
end
$$;
revoke all on function public.owner_delivery_totals(date, date) from public, anon;
grant execute on function public.owner_delivery_totals(date, date) to authenticated;
