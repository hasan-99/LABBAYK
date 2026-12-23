-- Periods use local delivery days. Only settled, unreversed orders count.
create or replace function public.owner_delivery_analytics(
  p_from date, p_to date, p_detail text default ''
) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_app_owner(auth.uid()) then
    raise exception 'Owner only' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to-p_from not between 0 and 30
     or p_to > (now() at time zone 'Asia/Damascus')::date then
    raise exception 'Invalid period' using errcode = '22023';
  end if;
  return (
    with visible as (
      select o.id,o.customer_id,o.store_id,o.created_at,o.delivered_at,o.status,
        (o.created_at at time zone 'Asia/Damascus') as placed,
        (o.delivered_at at time zone 'Asia/Damascus')::date as day,
        case when o.personal_delivery_gift_id is not null then 'gift'
          when o.welcome_free_delivery then 'welcome' end as promo
      from public.orders o
      where not exists (select from private.admin_order_archive a where a.order_id=o.id)
    ), done as (
      select v.*,row_number() over(partition by v.customer_id order by v.delivered_at,v.id) seq,
        round(s.delivery_fee_minor::numeric*s.commission_rate_basis_points/10000) gross,
        s.commission_amount_minor net, s.loyalty_discount_minor discount,
        s.cash_collected_minor-s.purchase_amount_minor as collected
      from visible v join public.cash_settlements s on s.order_id=v.id
      where v.status='settled' and v.day is not null
        and not exists (select from public.cash_settlement_reversals r where r.settlement_id=s.id)
    ), period as (
      select * from done where day between p_from and p_to
    ), daily as (
      select p_from+i d,count(distinct p.customer_id) filter(where p.seq=1) fresh,
        count(distinct p.customer_id) filter(where p.seq>1) returning_count
      from generate_series(0,p_to-p_from) i left join period p on p.day=p_from+i
      group by 1
    ), recipients as (
      select distinct on (promo,customer_id) promo,customer_id,id,delivered_at
      from period where promo is not null and discount>0 and customer_id is not null
      order by promo,customer_id,delivered_at,id
    ), conversions as (
      -- A later paid order can be outside the chosen cohort period.
      select r.promo,r.customer_id,r.id,r.delivered_at,count(d.id) paid,
        array_agg(d.id order by d.created_at) filter(where d.id is not null) ids
      from recipients r left join done d on d.customer_id=r.customer_id
        and d.created_at>r.delivered_at and d.promo is null and d.collected>0
      group by r.promo,r.customer_id,r.id,r.delivered_at
    ), submitted as (
      select * from visible where placed::date between p_from and p_to
    )
    select jsonb_build_object(
      'days',(select jsonb_agg(jsonb_build_array(d,fresh,returning_count) order by d) from daily),
      'new',count(distinct p.customer_id) filter(where p.seq=1),
      'repeat',count(distinct p.customer_id) filter(where p.seq>1),
      'offers',(select jsonb_object_agg(k, jsonb_build_array(n,b)) from
        (select promo k,count(*) n,count(*) filter(where paid>0) b from conversions group by promo) x),
      'people',(select jsonb_agg(jsonb_build_object('name',private.activity_person_name(customer_id),
        'order',id,'paid',ids) order by paid desc,delivered_at desc)
        from conversions where promo=p_detail),
      'gross',coalesce(sum(gross),0),'net',coalesce(sum(net),0),
      'discount',coalesce(sum(discount),0),
      'stores',(select jsonb_agg(jsonb_build_array(name,n) order by n desc,name) from
        (select s.name,count(*) n from period t join public.stores s on s.id=t.store_id
         group by s.id,s.name order by n desc,s.name limit 3) top_stores),
      'total',(select count(*) from submitted),
      'cancelled',(select count(*) from submitted where status='cancelled'),
      'peak',(select extract(hour from placed)::int from submitted where status<>'cancelled'
        group by 1 order by count(*) desc,1 limit 1)
    ) from period p
  );
end
$$;
revoke all on function public.owner_delivery_analytics(date,date,text) from public,anon;
grant execute on function public.owner_delivery_analytics(date,date,text) to authenticated;
