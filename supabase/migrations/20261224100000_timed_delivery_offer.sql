-- Timed delivery offer: between two hours of the day (Damascus time), delivery costs one set price.
-- The app owner sets it; customers see it on the home page while it runs. The price is fixed for an
-- order the moment it is sent: an order sent inside the hours keeps the price even when it is priced
-- after they end. Nothing here changes how an order is priced: the administrator still enters the fee,
-- and the pricing sheet only fills the field with the offer price.
create table if not exists public.delivery_time_offer (
  id boolean primary key default true check (id),
  enabled boolean not null default false,
  from_minute smallint not null default 660 check (from_minute between 0 and 1439),
  to_minute smallint not null default 1020 check (to_minute between 0 and 1439),
  fee_minor bigint not null default 10000 check (fee_minor between 0 and 100000000),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint delivery_time_offer_not_equal check (from_minute <> to_minute)
);
insert into public.delivery_time_offer (id) values (true) on conflict (id) do nothing;
alter table public.delivery_time_offer enable row level security;
revoke all on public.delivery_time_offer from public, anon, authenticated;

alter table public.orders add column if not exists timed_delivery_fee_minor bigint
  check (timed_delivery_fee_minor is null or timed_delivery_fee_minor between 0 and 100000000);

-- The offer at p_now. 'active' is the only thing the customer's app acts on; 'changes_at' is when it
-- starts or ends next, so the app asks again at that moment. An end hour earlier than the start hour
-- means the offer runs past midnight.
create or replace function private.delivery_time_offer_state(p_now timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  o public.delivery_time_offer%rowtype;
  v_local timestamp := p_now at time zone 'Asia/Damascus';
  v_day timestamp := date_trunc('day', p_now at time zone 'Asia/Damascus');
  v_minute integer;
  v_active boolean;
  v_next integer;
begin
  select t.id, t.enabled, t.from_minute, t.to_minute, t.fee_minor, t.updated_at, t.updated_by
    into o from public.delivery_time_offer t where t.id;
  if not found then return null; end if;
  v_minute := extract(hour from v_local)::integer * 60 + extract(minute from v_local)::integer;
  v_active := o.enabled and case when o.from_minute < o.to_minute
    then v_minute >= o.from_minute and v_minute < o.to_minute
    else v_minute >= o.from_minute or v_minute < o.to_minute end;
  v_next := case when v_active then o.to_minute else o.from_minute end;
  return jsonb_build_object('enabled', o.enabled, 'active', v_active, 'from_minute', o.from_minute,
    'to_minute', o.to_minute, 'fee_minor', o.fee_minor,
    'changes_at', case when o.enabled then (v_day + make_interval(mins => v_next)
      + case when v_minute < v_next then interval '0' else interval '1 day' end) at time zone 'Asia/Damascus' end,
    'now', p_now);
end;
$$;
revoke all on function private.delivery_time_offer_state(timestamptz) from public, anon, authenticated;

-- The app reads the delivery hours once when it opens: whatever else the home page needs rides along
-- in the same answer, so it costs no extra request. Each part is looked up when the function runs, so
-- the migrations that add them can be applied in any order, and none of them can break the answer.
create or replace function public.get_delivery_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v jsonb := private.delivery_state(now()); v_part jsonb;
begin
  if to_regprocedure('private.delivery_time_offer_state(timestamp with time zone)') is not null then
    begin
      execute 'select private.delivery_time_offer_state(now())' into v_part;
      v := v || jsonb_build_object('time_offer', v_part);
    exception when others then null;
    end;
  end if;
  if to_regprocedure('private.top_ordered_state()') is not null then
    begin
      execute 'select private.top_ordered_state()' into v_part;
      v := v || jsonb_build_object('top_ordered', v_part);
    exception when others then null;
    end;
  end if;
  if to_regprocedure('private.home_deals_state()') is not null then
    begin
      execute 'select private.home_deals_state()' into v_part;
      v := v || jsonb_build_object('home_deals', v_part);
    exception when others then null;
    end;
  end if;
  return v;
end;
$$;
revoke all on function public.get_delivery_status() from public, anon;
grant execute on function public.get_delivery_status() to authenticated;

-- An order sent while the offer runs carries the offer price from then on.
create or replace function private.stamp_timed_delivery_fee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v jsonb;
begin
  -- An offer must never stand in the way of an order: anything unexpected leaves the order without it.
  begin
    v := private.delivery_time_offer_state(now());
    new.timed_delivery_fee_minor := case when (v ->> 'active')::boolean then (v ->> 'fee_minor')::bigint end;
  exception when others then
    new.timed_delivery_fee_minor := null;
  end;
  return new;
end;
$$;
revoke all on function private.stamp_timed_delivery_fee() from public, anon, authenticated;
drop trigger if exists orders_stamp_timed_delivery_fee on public.orders;
create trigger orders_stamp_timed_delivery_fee before insert on public.orders
  for each row execute function private.stamp_timed_delivery_fee();

-- Administrator: the offer price an order was sent with (null when it was sent outside the offer, or
-- when its delivery is a gift and so stays free). The pricing sheet fills the fee field with it.
create or replace function public.admin_order_timed_delivery_fee(p_order_id uuid)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  return (select case when o.welcome_free_delivery then null else o.timed_delivery_fee_minor end
    from public.orders o where o.id = p_order_id);
end;
$$;
revoke all on function public.admin_order_timed_delivery_fee(uuid) from public, anon;
grant execute on function public.admin_order_timed_delivery_fee(uuid) to authenticated;

-- App owner only: switch the offer on or off and set its hours (minutes from midnight) and price.
create or replace function public.set_delivery_time_offer(p_enabled boolean, p_from_minute integer, p_to_minute integer, p_fee_minor bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_actor uuid := auth.uid(); v_before jsonb;
begin
  if not private.is_app_owner(v_actor) then raise exception 'Only the app owner can change this offer'; end if;
  if p_enabled is null then raise exception 'Enabled flag is required'; end if;
  if p_from_minute is null or p_to_minute is null or p_from_minute not between 0 and 1439
    or p_to_minute not between 0 and 1439 or p_from_minute = p_to_minute then
    raise exception 'Invalid offer hours';
  end if;
  if p_fee_minor is null or p_fee_minor not between 0 and 100000000 then raise exception 'Invalid offer price'; end if;
  insert into public.delivery_time_offer (id) values (true) on conflict (id) do nothing;
  select jsonb_build_object('enabled', t.enabled, 'from_minute', t.from_minute, 'to_minute', t.to_minute, 'fee_minor', t.fee_minor)
    into v_before from public.delivery_time_offer t where t.id for update;
  update public.delivery_time_offer
    set enabled = p_enabled, from_minute = p_from_minute, to_minute = p_to_minute, fee_minor = p_fee_minor,
        updated_at = now(), updated_by = v_actor
    where id;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
    values (v_actor, 'set_delivery_time_offer', 'delivery_time_offer', '1', 'Timed delivery offer changed', v_before,
      jsonb_build_object('enabled', p_enabled, 'from_minute', p_from_minute, 'to_minute', p_to_minute, 'fee_minor', p_fee_minor));
  return private.delivery_time_offer_state(now());
end;
$$;
revoke all on function public.set_delivery_time_offer(boolean, integer, integer, bigint) from public, anon;
grant execute on function public.set_delivery_time_offer(boolean, integer, integer, bigint) to authenticated;

notify pgrst, 'reload schema';
