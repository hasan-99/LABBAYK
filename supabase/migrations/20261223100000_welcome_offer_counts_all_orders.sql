-- The welcome offer is the customer's first orders, counted over the whole life of the account.
--
-- It used to count only the orders made since the offer was last switched on, so switching it off and on again
-- gave every customer, including those who had used all of it, a fresh set of free deliveries. Now a customer
-- who already has that many orders gets nothing when the offer comes back, one who used part of it keeps the
-- rest, and a customer with no order yet gets all of it. Cancelled orders and orders covered by a personal
-- delivery gift still do not count. Orders already marked free stay free.

create or replace function private.apply_loyalty_delivery_discount()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_enabled boolean;
  v_free_orders integer;
begin
  if tg_op = 'INSERT' then
    new.welcome_free_delivery := false;
    new.personal_delivery_gift_id := null;
    if new.customer_id is not null then
      perform pg_advisory_xact_lock(hashtextextended('welcome:' || new.customer_id::text, 0));
      new.personal_delivery_gift_id := private.open_delivery_gift(new.customer_id, false);
      if new.personal_delivery_gift_id is not null then
        -- The original fee-covered flag is also used before pricing by driver/admin clients.
        new.welcome_free_delivery := true;
        -- Legacy clients must not redeem loyalty points on a free delivery.
        if new.loyalty_discount_tier_points > 0 then
          raise exception 'Delivery is already free. Submit without redeeming loyalty points.';
        end if;
      elsif new.loyalty_discount_tier_points = 0 then
        select welcome_enabled, welcome_free_orders
          into v_enabled, v_free_orders from public.app_offers where id = 1;
        -- Every order the customer ever kept counts, not only those since the offer was last switched on.
        if v_enabled and (
          select count(o.id) from public.orders o where o.customer_id = new.customer_id
            and o.status <> 'cancelled' and o.personal_delivery_gift_id is null
        ) < coalesce(v_free_orders, 3) then new.welcome_free_delivery := true; end if;
      end if;
    end if;
  end if;
  if new.personal_delivery_gift_id is not null or new.welcome_free_delivery then
    new.loyalty_discount_minor := new.delivery_fee_minor;
  else
    new.loyalty_discount_minor := least(new.delivery_fee_minor,
      private.loyalty_discount_for(new.delivery_fee_minor,new.loyalty_discount_tier_points));
  end if;
  return new;
end;
$$;

create or replace function private.get_welcome_offer()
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
  select o.welcome_enabled, o.welcome_free_orders, o.welcome_started_at
    into v_enabled, v_free, v_started from public.app_offers o where o.id = 1;
  v_enabled := coalesce(v_enabled, false);
  v_free := coalesce(v_free, 3);
  select count(o.id) into v_used from public.orders o where o.customer_id = v_user
    and o.status <> 'cancelled' and o.personal_delivery_gift_id is null;
  return query select v_enabled, v_free,
    case when v_enabled then greatest(0, v_free - v_used) else 0 end,
    coalesce((select array_agg(o.id) from public.orders o
      where o.customer_id = v_user and o.welcome_free_delivery and o.personal_delivery_gift_id is null and o.status <> 'cancelled'), '{}'::uuid[]), v_started;
end;
$$;
