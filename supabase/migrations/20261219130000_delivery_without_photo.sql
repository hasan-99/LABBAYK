-- The driver finishes a delivery without a photo: he records the amount he collected (and an optional
-- note) and the order is done. Everything else is what confirm_order_delivery_with_photo does: the same
-- checks on the driver and the order, the same 'delivery_confirmed' event and the same automatic settlement.
-- The photo function stays as it is (an older app version keeps working).
-- A repeated call after the order was already delivered by this driver answers quietly, so a lost answer on
-- a weak connection does not show a failure.
-- Safe to run more than once.

begin;

create or replace function private.confirm_order_delivered(
  p_order_id uuid,
  p_cash_collected_minor bigint,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
begin
  if p_cash_collected_minor is null or p_cash_collected_minor not between 0 and 100000000 then
    raise exception 'Invalid collected amount';
  end if;
  if char_length(coalesce(p_note, '')) > 500 then raise exception 'Note is too long'; end if;

  select * into v_order
  from public.orders
  where id = p_order_id and driver_id = v_actor
  for update;
  if not found then raise exception 'Assigned order not found'; end if;
  if not exists (
    select 1 from public.driver_profiles
    where user_id = v_actor and review_status = 'approved'
  ) then raise exception 'Approved driver required'; end if;
  -- the first call went through and its answer was lost
  if v_order.status in ('delivered', 'settled') then return; end if;
  if v_order.status <> 'delivering' then raise exception 'Order is not out for delivery'; end if;

  update public.orders
  set status = 'delivered',
      delivered_at = now(),
      cash_collected_minor = p_cash_collected_minor,
      delivery_note = nullif(trim(coalesce(p_note, '')), ''),
      delivery_code_hash = null,
      delivery_code_expires_at = null
  where id = p_order_id;

  insert into public.order_events(order_id, actor_id, event_type, details)
  values (
    p_order_id,
    v_actor,
    'delivery_confirmed',
    jsonb_build_object(
      'purchase_amount_minor', v_order.purchase_amount_minor,
      'delivery_fee_minor', v_order.delivery_fee_minor,
      'proof_path', null,
      'cash_collected_minor', p_cash_collected_minor,
      'note', nullif(trim(coalesce(p_note, '')), '')
    )
  );

  if v_order.purchase_amount_minor is not null
    and v_order.commission_rate_basis_points is not null then
    perform private.settle_order_cash(p_order_id, gen_random_uuid(), v_actor);
  end if;
end;
$$;

create or replace function public.confirm_order_delivered(p_order_id uuid, p_cash_collected_minor bigint, p_note text default null)
returns void language sql security invoker set search_path = ''
as $$ select private.confirm_order_delivered($1, $2, $3); $$;

revoke all on function private.confirm_order_delivered(uuid, bigint, text) from public, anon;
revoke all on function public.confirm_order_delivered(uuid, bigint, text) from public, anon;
grant execute on function private.confirm_order_delivered(uuid, bigint, text) to authenticated;
grant execute on function public.confirm_order_delivered(uuid, bigint, text) to authenticated;

notify pgrst, 'reload schema';

commit;
