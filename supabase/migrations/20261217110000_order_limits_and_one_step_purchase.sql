-- Three rules, all decided by the owner:
--   1. A customer may have at most 3 orders open at the same time.
--   2. A driver may carry at most 2 orders at the same time. An order the administration sends to one named driver
--      is the administration's own decision and is accepted above that number.
--   3. The driver's purchase button saves the amount and confirms the purchase in one step, so the amount that is
--      confirmed is always the amount that driver typed.
-- Nothing is deleted and no existing order is changed. Orders already open or already in a driver's hands stay as
-- they are; the limits only refuse the next one.

-- 1. Customer: at most 3 open orders -------------------------------------------------------------------------------
-- Open means the order is still on its way: every status before delivery. Delivered, settled, cancelled and
-- disputed orders do not count.
create or replace function private.enforce_customer_open_order_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_open integer;
begin
  -- One customer's new orders are counted one at a time, so several sent at the same moment cannot all pass.
  perform pg_advisory_xact_lock(hashtextextended('open-orders:' || new.customer_id::text, 0));
  -- A repeat of a request that already went through is not a new order; the insert itself leaves it alone.
  if exists (
    select 1 from public.orders o
    where o.customer_id = new.customer_id and o.idempotency_key = new.idempotency_key
  ) then
    return new;
  end if;
  select count(*) into v_open
  from public.orders o
  where o.customer_id = new.customer_id
    and o.status in ('requested','quoted','searching','accepted','assigned','shopping','awaiting_approval','purchased','delivering');
  if v_open >= 3 then
    raise exception 'Customer open order limit reached';
  end if;
  return new;
end;
$function$;

revoke all on function private.enforce_customer_open_order_limit() from public, anon, authenticated;

drop trigger if exists orders_limit_customer_open on public.orders;
create trigger orders_limit_customer_open
  before insert on public.orders
  for each row execute function private.enforce_customer_open_order_limit();

-- 2. Driver: at most 2 orders in hand ------------------------------------------------------------------------------
-- The function is the one from 20261216150000 with one check added before the order is given to the driver.
-- Two acceptances by the same driver at the same moment are already taken one at a time (the driver's own row is
-- locked first), so both cannot slip under the limit together.
create or replace function private.accept_order_offer(p_offer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare v_driver_id uuid:=auth.uid(); v_offer public.order_offers%rowtype; v_order public.orders%rowtype; v_order_id uuid; v_in_hand integer; v_sent_to_him boolean;
begin
  if v_driver_id is null then raise exception 'Authentication required'; end if;
  perform 1 from public.driver_profiles dp join public.user_roles ur on ur.user_id=dp.user_id
    where dp.user_id=v_driver_id and ur.role='driver' and dp.review_status='approved' and dp.is_online for update of dp;
  if not found then raise exception 'Approved online driver access required'; end if;
  -- The order is locked before the offer: the same order every other writer of this order uses.
  select order_id into v_order_id from public.order_offers where id=p_offer_id and driver_id=v_driver_id;
  if not found then raise exception 'Offer expired or unavailable'; end if;
  select * into v_order from public.orders where id=v_order_id for update;
  select * into v_offer from public.order_offers where id=p_offer_id and driver_id=v_driver_id and status='pending' and expires_at>now() for update;
  if not found then raise exception 'Offer expired or unavailable'; end if;
  if v_order.id is null or v_order.status<>'searching' or v_order.driver_id is not null then raise exception 'Another driver already accepted this order'; end if;
  select count(*) into v_in_hand from public.orders o
    where o.driver_id=v_driver_id and o.status in ('accepted','assigned','shopping','awaiting_approval','purchased','delivering');
  if v_in_hand >= 2 then
    -- The last dispatch of this order says whether the administration sent it to this driver by name.
    select e.details->>'dispatch_mode'='single_driver' and e.details->>'driver_id'=v_driver_id::text into v_sent_to_him
      from public.order_events e where e.order_id=v_order_id and e.event_type='offers_dispatched'
      order by e.created_at desc, e.id desc limit 1;
    if not coalesce(v_sent_to_him, false) then raise exception 'Driver active order limit reached'; end if;
  end if;
  update public.orders set status='accepted',driver_id=v_driver_id,accepted_at=now() where id=v_order.id;
  update public.order_offers set status='accepted',responded_at=now() where id=v_offer.id;
  update public.order_offers set status='revoked',responded_at=now() where order_id=v_order.id and id<>v_offer.id and status='pending';
  insert into public.order_events(order_id,actor_id,event_type) values(v_order.id,v_driver_id,'driver_accepted');
  return v_order.id;
end;
$function$;

-- 3. Purchase: amount and confirmation in one step -----------------------------------------------------------------
-- The two existing steps (record_order_purchase, then confirm_order_purchase or store_mark_order_picked) are kept
-- and are what this function runs, inside one lock on the order. Nothing can change the amount between them.
create or replace function private.complete_order_purchase(p_order_id uuid, p_purchase_amount_minor bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare v_actor uuid := auth.uid(); v_order public.orders%rowtype;
begin
  if p_purchase_amount_minor is null or p_purchase_amount_minor not between 0 and 100000000 then raise exception 'Invalid purchase amount'; end if;
  select * into v_order from public.orders where id=p_order_id and driver_id=v_actor for update;
  if not found then raise exception 'Assigned order not found'; end if;
  -- A repeat of a call whose answer was lost: the purchase is already confirmed with this same amount.
  if v_order.status in ('purchased','delivering','delivered','settled') and v_order.purchase_amount_minor = p_purchase_amount_minor then
    return;
  end if;
  if v_order.purchase_amount_minor is distinct from p_purchase_amount_minor then
    perform private.record_order_purchase(p_order_id, p_purchase_amount_minor);
  end if;
  if v_order.store_id is not null then
    perform public.store_mark_order_picked(p_order_id);
  else
    perform private.confirm_order_purchase(p_order_id);
  end if;
end;
$function$;

create or replace function public.complete_order_purchase(p_order_id uuid, p_purchase_amount_minor bigint)
returns void
language sql
set search_path = ''
as $function$ select private.complete_order_purchase($1, $2); $function$;

revoke all on function private.complete_order_purchase(uuid, bigint) from public, anon;
grant execute on function private.complete_order_purchase(uuid, bigint) to authenticated;
revoke all on function public.complete_order_purchase(uuid, bigint) from public, anon;
grant execute on function public.complete_order_purchase(uuid, bigint) to authenticated;

-- The app's API layer learns about the new function at once.
notify pgrst, 'reload schema';
