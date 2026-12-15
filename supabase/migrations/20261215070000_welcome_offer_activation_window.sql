-- A new activation grants every account a fresh allotment. Existing active campaigns
-- begin at their recorded activation time, so historic orders remain outside this offer.
alter table public.app_offers add column if not exists welcome_started_at timestamptz;
update public.app_offers o set welcome_started_at = (
  select max(a.created_at) from public.admin_audit_log a
  where a.action = 'set_welcome_offer' and a.after_data->>'welcome_enabled' = 'true'
) where o.id = 1 and o.welcome_enabled and o.welcome_started_at is null;

create or replace function private.apply_loyalty_delivery_discount()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_enabled boolean;
  v_free_orders integer;
  v_started timestamptz;
begin
  if tg_op = 'INSERT' then
    -- Never taken from the caller.
    new.welcome_free_delivery := false;
    if new.customer_id is not null and new.loyalty_discount_tier_points = 0 then
      select welcome_enabled, welcome_free_orders, welcome_started_at into v_enabled, v_free_orders, v_started from public.app_offers where id = 1;
      if coalesce(v_enabled, false) and v_started is not null and (
        select count(*) from public.orders o where o.customer_id = new.customer_id and o.status <> 'cancelled' and o.created_at >= v_started
      ) < v_free_orders then
        new.welcome_free_delivery := true;
      end if;
    end if;
  end if;
  if new.welcome_free_delivery then
    new.loyalty_discount_minor := new.delivery_fee_minor;
  else
    new.loyalty_discount_minor := least(new.delivery_fee_minor,
      private.loyalty_discount_for(new.delivery_fee_minor,new.loyalty_discount_tier_points));
  end if;
  return new;
end;
$$;

create or replace function private.set_welcome_offer(p_enabled boolean,p_free_orders integer,p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_actor uuid := auth.uid(); v_before public.app_offers%rowtype;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_enabled is null then raise exception 'Enabled flag is required'; end if;
  if p_free_orders is null or p_free_orders not between 1 and 10 then raise exception 'Free orders must be 1 to 10'; end if;
  if p_reason is null or char_length(trim(p_reason)) not between 5 and 500 then raise exception 'A reason is required'; end if;
  select * into v_before from public.app_offers where id = 1 for update;
  if not found then raise exception 'Offers row is missing'; end if;
  update public.app_offers set welcome_enabled = p_enabled, welcome_free_orders = p_free_orders,
    welcome_started_at = case when p_enabled and not v_before.welcome_enabled then clock_timestamp() else v_before.welcome_started_at end,
    updated_by = v_actor, updated_at = now() where id = 1;
  insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,reason,before_data,after_data)
    values(v_actor,'set_welcome_offer','app_offer','1',trim(p_reason),
      jsonb_build_object('welcome_enabled',v_before.welcome_enabled,'welcome_free_orders',v_before.welcome_free_orders),
      jsonb_build_object('welcome_enabled',p_enabled,'welcome_free_orders',p_free_orders));
end;
$$;

drop function public.get_welcome_offer();
drop function private.get_welcome_offer();

create function private.get_welcome_offer()
returns table(enabled boolean, free_orders integer, remaining integer, order_ids uuid[], started_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_enabled boolean;
  v_free integer;
  v_used integer;
  v_started timestamptz;
begin
  if v_user is null then raise exception 'Authentication required'; end if;
  select o.welcome_enabled, o.welcome_free_orders, o.welcome_started_at into v_enabled, v_free, v_started from public.app_offers o where o.id = 1;
  v_enabled := coalesce(v_enabled, false);
  v_free := coalesce(v_free, 3);
  select count(*) into v_used from public.orders o where o.customer_id = v_user and o.status <> 'cancelled' and o.created_at >= v_started;
  return query select v_enabled, v_free,
    case when v_enabled then greatest(0, v_free - v_used) else 0 end,
    coalesce((select array_agg(o.id) from public.orders o
      where o.customer_id = v_user and o.welcome_free_delivery and o.created_at >= v_started and o.status <> 'cancelled'), '{}'::uuid[]), v_started;
end;
$$;

revoke all on function private.get_welcome_offer() from public, anon;
grant execute on function private.get_welcome_offer() to authenticated;

create function public.get_welcome_offer()
returns table(enabled boolean, free_orders integer, remaining integer, order_ids uuid[], started_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  select * from private.get_welcome_offer();
$$;
revoke all on function public.get_welcome_offer() from public, anon;
grant execute on function public.get_welcome_offer() to authenticated;

notify pgrst, 'reload schema';
