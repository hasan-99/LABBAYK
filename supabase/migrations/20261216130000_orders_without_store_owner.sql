-- Store orders no longer pass through the shop owner.
--
-- Before: an order from a partner shop waited for the shop's owner three times. A shop without a linked owner
--   could not be shown or ordered from; the driver could record only the invoice the owner had typed in; and the
--   driver could confirm pickup only after the owner pressed "ready".
-- Now: a store order runs exactly like an ordinary order. It goes to the administrators, who price the delivery
--   and send it to one driver or to all. The driver who accepts goes to that shop, buys, pays, records what he
--   paid and delivers. The administrators manage the shops: details, items, item photos, sold-out items and pauses.
--   Nobody at the shop accepts, rejects, prices or is notified.
--
-- What changes:
--   1. create_store_order: no owner is required; the order is created with no shop-side status.
--   2. record_order_purchase: the amount is whatever the driver paid (no shop invoice to match).
--   3. store_mark_order_picked: the driver confirms pickup as soon as he has recorded the amount.
--   4. A shop can be shown without an owner, and removing an owner no longer hides it.
--   5. The shop owner's notifications, reminders and the per-minute reminder job are removed.
--   6. The owner's functions and direct writes are closed. Administrators get the item-photo folder.
--   7. Shop phone numbers the owners had entered are copied to store_contacts where the shop has none, and the
--      driver of an open store order can read that shop's number (driver_store_phones).
-- Nothing is deleted: store_owners, store_invites and every order column stay as they are.
-- Safe to run more than once.

begin;

-- ---------------------------------------------------------------- 1. customer creates a store order
create or replace function public.create_store_order(
  p_store_id uuid, p_idempotency_key uuid, p_address_id uuid, p_request_text text,
  p_is_urgent boolean, p_loyalty_discount_tier_points integer
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_store public.stores%rowtype; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  -- a retry of a request that already went through (the answer was lost on the way back)
  select id into v_id from public.orders where customer_id = auth.uid() and idempotency_key = p_idempotency_key and store_id = p_store_id;
  if v_id is not null then return v_id; end if;
  select * into v_store from public.stores where id = p_store_id and visible;
  if not found then raise exception 'Store is not available'; end if;
  if v_store.paused_until is not null and v_store.paused_until > now() then raise exception 'Store is not accepting orders'; end if;
  if not private.store_is_open(v_store.open_hour, v_store.close_hour) then raise exception 'Store is closed'; end if;
  v_id := private.create_customer_order(p_idempotency_key, p_address_id, p_request_text, p_is_urgent, p_loyalty_discount_tier_points);
  -- store_status stays empty: the shop has no stage of its own. It becomes 'picked' when the driver collects the order.
  update public.orders set store_id = p_store_id where id = v_id and store_id is null;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- 2. the driver records what he paid
create or replace function private.record_order_purchase(p_order_id uuid,p_purchase_amount_minor bigint)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_actor uuid:=auth.uid(); v_order public.orders%rowtype;
begin
  if p_purchase_amount_minor is null or p_purchase_amount_minor not between 0 and 100000000 then raise exception 'Invalid purchase amount'; end if;
  select * into v_order from public.orders where id=p_order_id and driver_id=v_actor for update;
  if not found then raise exception 'Assigned order not found'; end if;
  if not exists (select 1 from public.driver_profiles where user_id=v_actor and review_status='approved') then raise exception 'Approved driver required'; end if;
  if v_order.status <> 'shopping' then raise exception 'Order is not being shopped'; end if;
  update public.orders set purchase_amount_minor=p_purchase_amount_minor,purchased_at=null,purchase_approved_at=now() where id=p_order_id;
  insert into public.order_events(order_id,actor_id,event_type,details)
  values (p_order_id,v_actor,'purchase_amount_proposed_within_budget',
    jsonb_build_object('purchase_amount_minor',p_purchase_amount_minor,'budget_ceiling_minor',v_order.budget_ceiling_minor));
  return 'shopping';
end;
$$;

-- ---------------------------------------------------------------- 3. the driver confirms pickup from the shop
create or replace function public.store_mark_order_picked(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_order public.orders%rowtype;
begin
  select * into v_order
  from public.orders
  where id = p_order_id and driver_id = v_actor and store_id is not null
  for update;

  if not found then raise exception 'Assigned store order not found'; end if;
  if not exists (
    select 1 from public.driver_profiles dp
    where dp.user_id = v_actor and dp.review_status = 'approved'
  ) then raise exception 'Approved driver required'; end if;

  -- Safe retry if the first response was lost after the transaction committed.
  if v_order.status in ('purchased', 'delivering', 'delivered', 'settled') then
    return;
  end if;

  -- Same rule as an ordinary order (status 'shopping' and an amount recorded); the purchase audit and its
  -- notification are the ordinary ones.
  perform private.confirm_order_purchase(p_order_id);
  update public.orders set store_status = 'picked' where id = p_order_id;
  insert into public.order_events(order_id, actor_id, event_type, details)
  values (p_order_id, v_actor, 'store_picked', jsonb_build_object(
    'store_id', v_order.store_id,
    'price_minor', v_order.purchase_amount_minor
  ));
end;
$$;
revoke all on function public.store_mark_order_picked(uuid) from public, anon;
grant execute on function public.store_mark_order_picked(uuid) to authenticated;

-- The customer and the administrators are told the order was collected from the shop (as before; written out
-- again here because the repository had an older version that depended on the owner's invoice).
create or replace function private.notify_store_order_picked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_store_name text;
  v_no text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if not found or v_order.store_id is null or v_order.store_status is distinct from 'picked' then return new; end if;

  select s.name into v_store_name from public.stores s where s.id = v_order.store_id;
  v_no := left(v_order.id::text, 6);

  insert into public.notifications(recipient_id, order_id, source_event_id, event_type, title, body)
  select target.recipient_id, new.order_id, new.id, target.event_type, target.title, target.body
  from (
    select v_order.customer_id as recipient_id, 'store_picked'::text as event_type,
      'السائق استلم طلبك'::text as title,
      'استلم السائق طلبك من ' || coalesce(v_store_name, 'المحل') || '، وعم يوصله لعندك.'::text as body
    union
    select ur.user_id, 'store_picked_admin', 'السائق استلم طلب محل',
      'استلم السائق الطلب #' || v_no || ' من ' || coalesce(v_store_name, 'المحل') || '.'
    from public.user_roles ur where ur.role = 'super_admin'
  ) target
  where target.recipient_id is not null
  on conflict (recipient_id, source_event_id) where source_event_id is not null do nothing;
  return new;
end;
$$;
revoke all on function private.notify_store_order_picked() from public, anon, authenticated;
drop trigger if exists store_order_picked_notification on public.order_events;
create trigger store_order_picked_notification
after insert on public.order_events
for each row when (new.event_type = 'store_picked')
execute function private.notify_store_order_picked();

-- ---------------------------------------------------------------- 4. a shop needs no owner to be shown
drop trigger if exists stores_require_owner_to_show on public.stores;
drop trigger if exists stores_require_owner_on_insert on public.stores;
drop trigger if exists store_owners_hide_orphan on public.store_owners;

-- ---------------------------------------------------------------- 5. nothing is sent to the shop any more
drop trigger if exists zz_notify_store_order_event on public.order_events;
drop trigger if exists zz_notify_store_order_extras on public.order_events;
drop trigger if exists aa_release_store_order on public.orders;

do $$
begin
  perform cron.unschedule('nag-unanswered-store-orders');
exception when others then
  null; -- pg_cron not installed, or the job was never created
end;
$$;

-- Apps that have not updated yet still call this; it now does nothing.
create or replace function private.nag_unanswered_store_orders()
returns integer language sql security definer set search_path = '' as $$ select 0 $$;

-- ---------------------------------------------------------------- 6. the owner's side is closed
-- Functions: whatever signatures exist in this database lose their grant (the functions themselves are kept).
do $$
declare v_fn record;
begin
  for v_fn in
    select p.oid::regprocedure as signature
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in (
      'store_respond_order', 'store_mark_order_ready', 'store_add_order_item',
      'store_list_orders', 'store_order_history', 'store_sales_summary', 'store_owner_catalog',
      'store_set_paused', 'store_set_item_available', 'store_update_details', 'store_set_owner_phone',
      'redeem_store_invite', 'admin_create_store_invite'
    )
  loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn.signature);
  end loop;
end;
$$;

-- Direct access: an owner's account is now an ordinary customer account.
drop policy if exists stores_owner_read on public.stores;
drop policy if exists store_items_owner_read on public.store_items;
drop policy if exists store_items_owner_insert on public.store_items;
drop policy if exists store_items_owner_update on public.store_items;
drop policy if exists store_items_owner_delete on public.store_items;

-- Item photos: uploaded and removed by administrators (the bucket stays public to read).
drop policy if exists store_item_images_owner_insert on storage.objects;
drop policy if exists store_item_images_owner_delete on storage.objects;
drop policy if exists store_item_images_admin_insert on storage.objects;
drop policy if exists store_item_images_admin_update on storage.objects;
drop policy if exists store_item_images_admin_delete on storage.objects;
create policy store_item_images_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'store-item-images' and (select private.is_admin()));
create policy store_item_images_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'store-item-images' and (select private.is_admin()))
  with check (bucket_id = 'store-item-images' and (select private.is_admin()));
create policy store_item_images_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'store-item-images' and (select private.is_admin()));

-- ---------------------------------------------------------------- 7. shop phone numbers
-- A number an owner had entered is kept as the shop's number when the administrators had not saved one.
do $$
begin
  insert into public.store_contacts(store_id, phone)
  select distinct on (so.store_id) so.store_id, so.phone
  from public.store_owners so
  where so.phone is not null
  order by so.store_id, so.created_at
  on conflict (store_id) do nothing;
exception when undefined_column or undefined_table then
  null; -- the owner-phone or store-contacts migration was never applied here
end;
$$;

-- The driver of an open store order can call the shop: the numbers of the shops of his own open orders, nothing else.
create or replace function public.driver_store_phones()
returns table(order_id uuid, phone text)
language sql stable security definer set search_path = '' as $$
  select o.id, c.phone
  from public.orders o
  join public.store_contacts c on c.store_id = o.store_id
  where o.driver_id = auth.uid()
    and o.status not in ('cancelled', 'delivered', 'settled')
$$;
revoke all on function public.driver_store_phones() from public, anon;
grant execute on function public.driver_store_phones() to authenticated;

commit;
