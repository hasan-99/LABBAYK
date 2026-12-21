-- A gift is granted once. Its only reservation is a successfully inserted,
-- non-cancelled order. ON CONFLICT retries and failed orders cannot consume it.
create table private.delivery_gifts (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  granted_by uuid not null,
  request_id uuid not null unique,
  created_at timestamptz not null default clock_timestamp()
);
create index delivery_gifts_by_customer on private.delivery_gifts(customer_id, created_at desc);
alter table private.delivery_gifts enable row level security;
revoke all on private.delivery_gifts from public, anon, authenticated;

alter table public.orders add column personal_delivery_gift_id uuid
  references private.delivery_gifts(id) on delete set null;
create unique index orders_one_use_per_delivery_gift on public.orders(personal_delivery_gift_id)
  where personal_delivery_gift_id is not null and status <> 'cancelled';
create index orders_delivery_gift_history on public.orders(personal_delivery_gift_id)
  where personal_delivery_gift_id is not null;

-- Share the same audience rule as customer announcements. Search and grant both check it.
create function private.gift_customers()
returns table(customer_id uuid, customer_name text, phone_tail text)
language sql stable security definer set search_path = '' as $$
  select u.id, btrim(p.display_name), right(nullif(regexp_replace(u.phone, '[^0-9]', '', 'g'), ''), 4)
    from auth.users u join public.profiles p on p.id = u.id
   where u.deleted_at is null and nullif(btrim(p.display_name),'') is not null
     and not exists (select from public.user_roles r where r.user_id = u.id and r.role <> 'customer')
     and not exists (select from public.driver_profiles d where d.user_id = u.id and d.review_status = 'approved')
$$;

-- An assigned gift stays unavailable for a second grant until delivery, even if not yet priced.
create function private.open_delivery_gift(p_customer_id uuid, p_include_reserved boolean)
returns uuid language sql stable security definer set search_path = '' as $$
  select g.id from private.delivery_gifts g
  where g.customer_id = p_customer_id and not exists (
    select from public.orders o where o.personal_delivery_gift_id = g.id and o.status <> 'cancelled'
      and (not p_include_reserved or o.status in ('delivered', 'settled'))
  ) order by g.created_at, g.id limit 1
$$;
revoke all on function private.gift_customers(), private.open_delivery_gift(uuid, boolean) from public, anon, authenticated;

create function public.admin_find_gift_customers(p_query text)
returns table(customer_id uuid, customer_name text, phone_tail text, has_gift boolean)
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(btrim(left(coalesce(p_query, ''),80)));
begin
  if not private.is_admin() then raise insufficient_privilege; end if;
  if char_length(q) < 2 then return; end if;
  return query
    select c.customer_id, c.customer_name, c.phone_tail,
           private.open_delivery_gift(c.customer_id, true) is not null
      from private.gift_customers() c
     where strpos(lower(c.customer_name), q) > 0
     order by lower(c.customer_name) = q desc, lower(c.customer_name), c.customer_id limit 12;
end;
$$;

create function public.admin_grant_delivery_gift(p_customer_id uuid, p_request_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise insufficient_privilege; end if;
  if p_request_id is null or not exists (
    select from private.gift_customers() c where c.customer_id = p_customer_id
  ) then raise invalid_parameter_value using message = 'Choose a customer account'; end if;

  perform pg_advisory_xact_lock(hashtextextended('welcome:' || p_customer_id::text, 0));
  if exists (select from private.delivery_gifts where request_id = p_request_id
             and customer_id = p_customer_id and granted_by = auth.uid()) then return 'sent'; end if;
  if private.open_delivery_gift(p_customer_id, true) is not null then return 'already_active'; end if;
  insert into private.delivery_gifts(customer_id,granted_by,request_id)
    values(p_customer_id,auth.uid(),p_request_id);
  -- The existing notification triggers dispatch Expo and web push to this recipient only.
  insert into public.notifications(recipient_id,event_type,title,body)
    values(p_customer_id,'app_announcement','🎁 هدية من فريق لَبّيك',
           'إلك توصيلة وحدة ببلاش! أول طلب بتبعتو من هلّق، التوصيل علينا وبتدفع حق الأغراض بس.');
  return 'sent';
end;
$$;

-- The personal gift takes priority without consuming a welcome slot.
-- Use the existing full-fee discount which is also read by cash settlement and receipts.
create or replace function private.apply_loyalty_delivery_discount()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_enabled boolean;
  v_free_orders integer;
  v_started timestamptz;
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
        select welcome_enabled, welcome_free_orders, welcome_started_at
          into v_enabled, v_free_orders, v_started from public.app_offers where id = 1;
        if v_enabled and v_started is not null and (
          select count(*) from public.orders o where o.customer_id = new.customer_id
            and o.status <> 'cancelled' and o.created_at >= v_started and o.personal_delivery_gift_id is null
        ) < v_free_orders then new.welcome_free_delivery := true; end if;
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
  select count(*) into v_used from public.orders o where o.customer_id = v_user
    and o.status <> 'cancelled' and o.created_at >= v_started and o.personal_delivery_gift_id is null;
  return query select v_enabled, v_free,
    case when v_enabled then greatest(0, v_free - v_used) else 0 end,
    coalesce((select array_agg(o.id) from public.orders o
      where o.customer_id = v_user and o.welcome_free_delivery and o.personal_delivery_gift_id is null and o.created_at >= v_started and o.status <> 'cancelled'), '{}'::uuid[]), v_started;
end;
$$;

create function public.get_my_delivery_offer()
returns table(enabled boolean, free_orders integer, remaining integer, order_ids uuid[], started_at timestamptz, gift_id uuid)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_gift uuid;
begin
  if v_user is null then raise insufficient_privilege; end if;
  v_gift := private.open_delivery_gift(v_user, false);
  return query select (v_gift is not null or w.enabled),
      case when v_gift is not null then 1 else w.free_orders end,
      case when v_gift is not null then 1 else w.remaining end,
      w.order_ids || array(select o.id from public.orders o
        where o.customer_id = v_user and o.personal_delivery_gift_id is not null and o.status <> 'cancelled' order by o.created_at desc),
      w.started_at, v_gift
    from private.get_welcome_offer() w;
end;
$$;
revoke all on function public.admin_find_gift_customers(text), public.admin_grant_delivery_gift(uuid,uuid),
  public.get_my_delivery_offer() from public, anon;
grant execute on function public.admin_find_gift_customers(text), public.admin_grant_delivery_gift(uuid,uuid),
  public.get_my_delivery_offer() to authenticated;
notify pgrst, 'reload schema';
