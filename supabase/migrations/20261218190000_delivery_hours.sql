-- Delivery opening hours.
-- One settings row: the same hours every day (Damascus time), plus the administrator's own switch.
-- Until an administrator sets hours, nothing changes: delivery stays open around the clock.
create table if not exists public.delivery_hours (
  id boolean primary key default true check (id),
  open_minute smallint check (open_minute between 0 and 1439),
  close_minute smallint check (close_minute between 0 and 1439),
  -- Closed by an administrator: stays closed until an administrator opens it again.
  closed_by_admin boolean not null default false,
  -- Opened by an administrator outside the hours: open until this moment (the next opening time).
  forced_open_until timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint delivery_hours_both_or_none check ((open_minute is null) = (close_minute is null)),
  constraint delivery_hours_not_equal check (open_minute is null or open_minute <> close_minute)
);
insert into public.delivery_hours (id) values (true) on conflict (id) do nothing;
alter table public.delivery_hours enable row level security;
revoke all on public.delivery_hours from public, anon, authenticated;

-- Whether delivery is open at p_now, and when that changes next. 'now' is the server's clock, so the
-- app never has to trust the phone's.
-- A closing time earlier than the opening time means the hours run past midnight (9:00 → 1:00).
create or replace function private.delivery_state(p_now timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  h public.delivery_hours%rowtype;
  v_local timestamp := p_now at time zone 'Asia/Damascus';
  v_day timestamp := date_trunc('day', p_now at time zone 'Asia/Damascus');
  v_minute integer;
  v_in_hours boolean := true;
  v_next_open timestamptz;
  v_next_close timestamptz;
  v_length integer;
  v_open boolean;
  v_reason text;
  v_opens_at timestamptz;
  v_closes_at timestamptz;
begin
  select * into h from public.delivery_hours where id;
  if not found then
    return jsonb_build_object('open', true, 'reason', null, 'opens_at', null, 'closes_at', null,
      'open_minute', null, 'close_minute', null, 'closed_by_admin', false, 'forced_open', false, 'now', p_now);
  end if;
  v_minute := extract(hour from v_local)::integer * 60 + extract(minute from v_local)::integer;
  if h.open_minute is not null then
    v_in_hours := case when h.open_minute < h.close_minute
      then v_minute >= h.open_minute and v_minute < h.close_minute
      else v_minute >= h.open_minute or v_minute < h.close_minute end;
    v_next_open := (v_day + make_interval(mins => h.open_minute)
      + case when v_minute < h.open_minute then interval '0' else interval '1 day' end) at time zone 'Asia/Damascus';
    v_next_close := (v_day + make_interval(mins => h.close_minute)
      + case when v_minute < h.close_minute then interval '0' else interval '1 day' end) at time zone 'Asia/Damascus';
    v_length := (h.close_minute - h.open_minute + 1440) % 1440;
  end if;

  if h.closed_by_admin then
    v_open := false; v_reason := 'manual';
  elsif v_in_hours then
    v_open := true; v_closes_at := v_next_close;
  elsif h.forced_open_until is not null and h.forced_open_until > p_now then
    -- Opened by hand before the opening time: the day's hours follow straight on.
    v_open := true; v_closes_at := v_next_open + make_interval(mins => v_length);
  else
    v_open := false; v_reason := 'hours'; v_opens_at := v_next_open;
  end if;

  return jsonb_build_object('open', v_open, 'reason', v_reason, 'opens_at', v_opens_at, 'closes_at', v_closes_at,
    'open_minute', h.open_minute, 'close_minute', h.close_minute, 'closed_by_admin', h.closed_by_admin,
    'forced_open', v_open and not v_in_hours, 'now', p_now);
end;
$$;
revoke all on function private.delivery_state(timestamptz) from public, anon, authenticated;

-- What the app reads: customers to show «التوصيل مسكّر», administrators to show the settings card.
create or replace function public.get_delivery_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select private.delivery_state(now()); $$;
revoke all on function public.get_delivery_status() from public, anon;
grant execute on function public.get_delivery_status() to authenticated;

-- Administrator: set the daily hours (minutes from midnight), or clear them with two nulls (open around the clock).
create or replace function public.set_delivery_hours(p_open_minute integer, p_close_minute integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if (p_open_minute is null) <> (p_close_minute is null) then raise exception 'Set both times or neither'; end if;
  if p_open_minute is not null and (p_open_minute not between 0 and 1439 or p_close_minute not between 0 and 1439
    or p_open_minute = p_close_minute) then
    raise exception 'Invalid delivery hours';
  end if;
  insert into public.delivery_hours (id) values (true) on conflict (id) do nothing;
  update public.delivery_hours
    set open_minute = p_open_minute, close_minute = p_close_minute, forced_open_until = null,
        updated_at = now(), updated_by = auth.uid()
    where id;
  return private.delivery_state(now());
end;
$$;
revoke all on function public.set_delivery_hours(integer, integer) from public, anon;
grant execute on function public.set_delivery_hours(integer, integer) to authenticated;

-- Administrator: «سكّر التوصيل هلق» / «افتح التوصيل هلق».
-- Closing holds until an administrator opens again. Opening outside the hours holds until the next opening time.
create or replace function public.set_delivery_open(p_open boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state jsonb;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_open is null then raise exception 'Choose open or closed'; end if;
  insert into public.delivery_hours (id) values (true) on conflict (id) do nothing;
  update public.delivery_hours
    set closed_by_admin = not p_open, forced_open_until = null, updated_at = now(), updated_by = auth.uid()
    where id;
  v_state := private.delivery_state(now());
  if p_open and not (v_state->>'open')::boolean then
    update public.delivery_hours set forced_open_until = (v_state->>'opens_at')::timestamptz where id;
    v_state := private.delivery_state(now());
  end if;
  return v_state;
end;
$$;
revoke all on function public.set_delivery_open(boolean) from public, anon;
grant execute on function public.set_delivery_open(boolean) to authenticated;

-- No new order while delivery is closed. Sending the same order again (same request key) is not a new order.
create or replace function private.refuse_order_when_delivery_closed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((private.delivery_state(now())->>'open')::boolean, true) then return new; end if;
  if exists (select 1 from public.orders o
    where o.customer_id = new.customer_id and o.idempotency_key = new.idempotency_key) then
    return new;
  end if;
  raise exception 'Delivery is closed';
end;
$$;
revoke all on function private.refuse_order_when_delivery_closed() from public, anon, authenticated;
drop trigger if exists orders_delivery_open_check on public.orders;
create trigger orders_delivery_open_check
  before insert on public.orders
  for each row execute function private.refuse_order_when_delivery_closed();
