#!/usr/bin/env bash
# Local check of migrations/20261216130000_orders_without_store_owner.sql against a throwaway PostgreSQL with minimal
# Supabase stubs (auth, storage, roles, orders, profiles, notifications, order_events, create_customer_order).
# It builds the store-owner flow first (as in production), leaves two orders in the middle of it, applies the
# migration twice, and then walks a store order from a shop that has no owner at all.
# Usage: PGHOST=/tmp/pgsock PGPORT=54329 PGUSER=postgres bash supabase/verification/orders_without_store_owner_checks.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
psql -v ON_ERROR_STOP=1 -q -c "drop database if exists no_owner_check" -c "create database no_owner_check"
P="psql -v ON_ERROR_STOP=1 -q -t -A -o /dev/null -d no_owner_check"
$P <<'SQL'
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth; create schema private; create schema storage;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $f$;
grant usage on schema auth, private, public, storage to authenticated, anon;
grant execute on function auth.uid() to authenticated;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated;
create table public.user_roles(user_id uuid, role text);
create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $f$ select exists(select 1 from public.user_roles where user_id=auth.uid() and role='super_admin') $f$;
grant execute on function private.is_admin() to authenticated;
create table public.profiles(id uuid primary key, display_name text);
create table public.driver_profiles(user_id uuid primary key, phone_e164 text, review_status text);
create table public.orders(id uuid primary key default gen_random_uuid(), customer_id uuid, driver_id uuid, address_id uuid, request_text text, status text default 'requested', delivery_quote_set_at timestamptz, accepted_at timestamptz, purchase_amount_minor bigint, budget_ceiling_minor bigint, purchase_approved_at timestamptz, purchased_at timestamptz, idempotency_key uuid, created_at timestamptz default now());
create table public.order_events(id bigint generated always as identity primary key, order_id uuid references public.orders(id) on delete cascade, actor_id uuid, event_type text not null, details jsonb not null default '{}', created_at timestamptz default now());
create table public.notifications(id bigint generated always as identity primary key, recipient_id uuid not null, order_id uuid, source_event_id bigint, source_offer_id uuid, event_type text not null, title text not null, body text not null, read_at timestamptz);
create unique index n_u on public.notifications(recipient_id, source_event_id) where source_event_id is not null;
grant select on public.notifications to authenticated;
create function private.create_customer_order(p_key uuid, p_addr uuid, p_text text, p_urgent boolean, p_pts integer) returns uuid language plpgsql security definer set search_path='' as $f$
declare v uuid; begin select id into v from public.orders where customer_id=auth.uid() and idempotency_key=p_key; if v is not null then return v; end if; insert into public.orders(customer_id,address_id,request_text,idempotency_key) values (auth.uid(),p_addr,p_text,p_key) returning id into v; return v; end $f$;
create function private.record_order_purchase(p_order_id uuid,p_purchase_amount_minor bigint) returns text language plpgsql security definer set search_path='' as $f$ begin return 'old'; end $f$;
create function public.record_order_purchase(p_order_id uuid,p_purchase_amount_minor bigint) returns text language sql security invoker set search_path='' as $f$ select private.record_order_purchase(p_order_id,p_purchase_amount_minor) $f$;
grant execute on function private.record_order_purchase(uuid,bigint), public.record_order_purchase(uuid,bigint) to authenticated;
-- the real purchase confirmation (20261116231737)
create function private.confirm_order_purchase(p_order_id uuid) returns void language plpgsql security definer set search_path = '' as $f$
declare v_actor uuid := auth.uid(); v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id=p_order_id and driver_id=v_actor for update;
  if not found then raise exception 'Assigned order not found'; end if;
  if not exists (select 1 from public.driver_profiles where user_id=v_actor and review_status='approved') then raise exception 'Approved driver required'; end if;
  if v_order.status <> 'shopping' or v_order.purchase_amount_minor is null then raise exception 'Purchase amount must be recorded before confirmation'; end if;
  update public.orders set status='purchased',purchased_at=now() where id=p_order_id;
  insert into public.order_events(order_id,actor_id,event_type,details) values (p_order_id,v_actor,'purchase_completed',jsonb_build_object('purchase_amount_minor',v_order.purchase_amount_minor));
end $f$;
create function public.confirm_order_purchase(p_order_id uuid) returns void language sql security invoker set search_path='' as $f$ select private.confirm_order_purchase(p_order_id) $f$;
grant execute on function private.confirm_order_purchase(uuid), public.confirm_order_purchase(uuid) to authenticated;
-- generic notifier stub: customer + driver get a generic row for every event (like the real one)
create function private.notify_order_event() returns trigger language plpgsql security definer set search_path='' as $f$
declare o public.orders%rowtype; begin select * into o from public.orders where id=new.order_id;
 insert into public.notifications(recipient_id,order_id,source_event_id,event_type,title,body)
 select r,new.order_id,new.id,new.event_type,'تحديث على الطلب','generic' from (select o.customer_id r union select o.driver_id) t where r is not null on conflict do nothing; return new; end $f$;
create trigger order_event_notification after insert on public.order_events for each row when (new.event_type not in ('store_unanswered')) execute function private.notify_order_event();
create table public.order_offers(id uuid primary key default gen_random_uuid(), order_id uuid, driver_id uuid, status text, responded_at timestamptz, expires_at timestamptz);
grant select on public.order_offers to authenticated;
grant select, update on public.orders to authenticated;
alter table public.orders enable row level security;
create policy o_own on public.orders for select to authenticated using (customer_id=auth.uid() or driver_id=auth.uid());
insert into auth.users values ('11111111-1111-1111-1111-111111111111'),('22222222-2222-2222-2222-222222222222'),('33333333-3333-3333-3333-333333333333'),('44444444-4444-4444-4444-444444444444'),('55555555-5555-5555-5555-555555555555');
-- 1 customer, 2 owner, 3 admin, 4 driver, 5 other user
insert into public.user_roles values ('33333333-3333-3333-3333-333333333333','super_admin');
insert into public.profiles values ('44444444-4444-4444-4444-444444444444','أحمد');
insert into public.driver_profiles values ('44444444-4444-4444-4444-444444444444','+963944123456','approved');
SQL
# Every store migration before this one, in order. 20261207094759 is applied after the files it builds on (its
# name sorts earlier than they do).
for m in 20261206120000_partner_stores 20261206130000_store_logos 20261207100000_store_owner_orders 20261207202409_store_item_fixed_prices \
  20261208100000_store_owner_followups 20261208110000_store_cancel_alert_and_additions 20261208213910_store_owner_item_management \
  20261209055507_store_item_hide_until_owner_returns 20261209091646_store_owner_edit_store_details 20261209100000_store_flow_fixes \
  20261209100036_store_item_images 20261209100241_store_item_image_path_validation 20261209120000_store_contacts \
  20261209130000_store_owner_phone 20261209140000_store_order_history 20261207094759_store_driver_pickup_accounting \
  20261210100000_store_orders_after_driver_accepts 20261213110000_store_owner_fast_reads 20261215110000_store_cover_photo \
  20261216100000_store_order_notifications_and_pickup; do
  $P -f "$here/../migrations/$m.sql" >/dev/null
done
$P -c "create view public.chk_orders as select * from public.orders; grant select on public.chk_orders to authenticated;"

# ---------------------------------------------------------------- before: the owner flow, with two orders left open
$P <<'SQL'
set role authenticated;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
insert into public.stores(id,name,kind,area,open_hour,close_hour) values ('a0000000-0000-4000-8000-000000000001','مأكولات خلفية','restaurant','باب توما',0,0);
insert into public.store_items(id,store_id,category,name,unit,emoji) values ('b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','شاورما','شاورما دجاج','سندويشة','🌯');
insert into public.store_owners(store_id,user_id) values ('a0000000-0000-4000-8000-000000000001','22222222-2222-2222-2222-222222222222');
update public.stores set visible=true where id='a0000000-0000-4000-8000-000000000001';
set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
select public.store_set_owner_phone('a0000000-0000-4000-8000-000000000001', '+963933000111');
-- order A: the owner has not answered yet.  order B: the owner priced it at 45,000 and marked it ready.
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
create temp table ord_a(id uuid) on commit preserve rows; grant all on ord_a to authenticated;
create temp table ord_b(id uuid) on commit preserve rows; grant all on ord_b to authenticated;
insert into ord_a select public.create_store_order('a0000000-0000-4000-8000-000000000001', gen_random_uuid(), gen_random_uuid(), '2 × شاورما دجاج', false, 0);
insert into ord_b select public.create_store_order('a0000000-0000-4000-8000-000000000001', gen_random_uuid(), gen_random_uuid(), '1 × شاورما دجاج', false, 0);
reset role;
update public.orders set delivery_quote_set_at=now(), driver_id='44444444-4444-4444-4444-444444444444', status='shopping', accepted_at=now() where id in ((select id from ord_a),(select id from ord_b));
insert into public.order_events(order_id,actor_id,event_type) select id,'44444444-4444-4444-4444-444444444444','driver_accepted' from public.orders;
set role authenticated; set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
select public.store_respond_order((select id from ord_b), true, 20::smallint, null, 45000);
select public.store_mark_order_ready((select id from ord_b));
-- the driver is locked on both, as the app is today
set request.jwt.claim.sub='44444444-4444-4444-4444-444444444444';
do $$ begin
  begin perform public.record_order_purchase((select id from ord_a), 30000); assert false, 'before: amount without a store price';
  exception when raise_exception then if sqlerrm like 'before:%' then raise; end if; end;
  begin perform public.record_order_purchase((select id from ord_b), 44000); assert false, 'before: amount other than the invoice';
  exception when raise_exception then if sqlerrm like 'before:%' then raise; end if; end;
end $$;
reset role;
create table public.keep_ids as select (select id from ord_a) as a, (select id from ord_b) as b;
grant select on public.keep_ids to authenticated;
SQL

# ---------------------------------------------------------------- the migration, twice
$P -f "$here/../migrations/20261216130000_orders_without_store_owner.sql"
$P -f "$here/../migrations/20261216130000_orders_without_store_owner.sql"

$P <<'SQL'
-- nothing was deleted
do $$ begin
  assert (select count(*) from public.store_owners)=1, 'owner link kept';
  assert (select store_price_minor from public.orders where id=(select b from public.keep_ids))=45000, 'old store price kept';
  assert (select phone from public.store_contacts where store_id='a0000000-0000-4000-8000-000000000001')='+963933000111', 'owner phone copied to the shop number';
  assert not exists (select 1 from pg_trigger where tgname in ('stores_require_owner_to_show','stores_require_owner_on_insert','store_owners_hide_orphan','zz_notify_store_order_event','zz_notify_store_order_extras','aa_release_store_order')), 'owner triggers removed';
  assert private.nag_unanswered_store_orders()=0, 'reminders do nothing';
end $$;
set role authenticated;

-- ---------- orders that were open when the migration ran
set request.jwt.claim.sub='44444444-4444-4444-4444-444444444444';
do $$ declare a uuid := (select a from public.keep_ids); b uuid := (select b from public.keep_ids); begin
  -- A: the owner never answered. The driver records what he paid and confirms.
  begin perform public.store_mark_order_picked(a); assert false, 'pickup without an amount';
  exception when raise_exception then if sqlerrm like 'pickup without%' then raise; end if; end;
  assert public.record_order_purchase(a, 30000)='shopping', 'driver records the amount (unanswered order)';
  perform public.store_mark_order_picked(a);
  assert (select status from public.chk_orders where id=a)='purchased', 'A purchased';
  assert (select store_status from public.chk_orders where id=a)='picked', 'A picked';
  perform public.store_mark_order_picked(a); -- a retry changes nothing
  -- B: the owner had typed 45,000; the driver paid 44,000.
  assert public.record_order_purchase(b, 44000)='shopping', 'driver records his own amount (priced order)';
  perform public.store_mark_order_picked(b);
  assert (select purchase_amount_minor from public.chk_orders where id=b)=44000, 'B amount is what the driver paid';
  assert (select count(*) from public.driver_store_phones())=2, 'the driver reads the shop number of his two open store orders';
end $$;
reset role;
do $$ begin assert (select count(*) from public.order_events where order_id=(select a from public.keep_ids) and event_type='store_picked')=1, 'a retried pickup is recorded once'; end $$;
set role authenticated;

-- ---------- the owner's side is closed
set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
do $$ declare b uuid := (select b from public.keep_ids); begin
  begin perform public.store_respond_order(b, false, null, 'x'); assert false, 'owner still answers';
  exception when insufficient_privilege then null; end;
  begin perform public.store_set_paused('a0000000-0000-4000-8000-000000000001', now() + interval '1 hour'); assert false, 'owner still pauses';
  exception when insufficient_privilege then null; end;
  begin perform public.store_set_item_available('b0000000-0000-4000-8000-000000000001', false); assert false, 'owner still hides items';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from public.store_list_orders(); assert false, 'owner still lists orders';
  exception when insufficient_privilege then null; end;
  begin perform public.redeem_store_invite('AAAAAAAAAAAA'); assert false, 'invite still redeems';
  exception when insufficient_privilege then null; end;
  update public.store_items set name='x' where id='b0000000-0000-4000-8000-000000000001';
  assert (select name from public.store_items where id='b0000000-0000-4000-8000-000000000001')='شاورما دجاج', 'owner cannot edit items';
  begin insert into storage.objects(bucket_id,name) values ('store-item-images','a0000000-0000-4000-8000-000000000001/x.jpg'); assert false, 'owner still uploads';
  exception when insufficient_privilege then null; end;
  assert public.nag_unanswered_store_orders()=0, 'old apps may still call the reminder';
end $$;

-- ---------- a shop with no owner at all
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
insert into public.stores(id,name,kind,area,open_hour,close_hour,visible) values ('a0000000-0000-4000-8000-000000000002','عصائر أبو عدي','restaurant','الكسوة',0,0,true);
insert into public.store_items(id,store_id,category,name,unit,emoji,fixed_price_minor) values ('b0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000002','عصائر','عصير برتقال','كاسة','🍊',8000);
insert into public.store_contacts(store_id,phone) values ('a0000000-0000-4000-8000-000000000002','+963944555666');
insert into storage.objects(bucket_id,name) values ('store-item-images','a0000000-0000-4000-8000-000000000002/juice.jpg');
update public.store_items set image_path='a0000000-0000-4000-8000-000000000002/juice.jpg', sold_out_until=now()+interval '100 years' where id='b0000000-0000-4000-8000-000000000002';
update public.store_items set sold_out_until=null where id='b0000000-0000-4000-8000-000000000002';
do $$ begin assert (select count(*) from public.stores where visible)=2, 'a shop is shown without an owner'; end $$;
-- removing the old owner link no longer hides the first shop
delete from public.store_owners where store_id='a0000000-0000-4000-8000-000000000001';
do $$ begin assert (select visible from public.stores where id='a0000000-0000-4000-8000-000000000001'), 'shop stays visible without its owner'; end $$;
-- the administrator pauses and resumes the shop directly
update public.stores set paused_until=now()+interval '1 hour' where id='a0000000-0000-4000-8000-000000000002';
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin begin perform public.create_store_order('a0000000-0000-4000-8000-000000000002', gen_random_uuid(), gen_random_uuid(), 'x', false, 0); assert false, 'paused shop took an order';
  exception when raise_exception then if sqlerrm like 'paused shop%' then raise; end if; end; end $$;
do $$ begin
  update public.stores set paused_until=null where id='a0000000-0000-4000-8000-000000000002';
  assert (select paused_until from public.stores where id='a0000000-0000-4000-8000-000000000002') is not null, 'a customer cannot resume a shop';
  begin insert into storage.objects(bucket_id,name) values ('store-item-images','a0000000-0000-4000-8000-000000000002/y.jpg'); assert false, 'customer uploads item photo';
  exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
update public.stores set paused_until=null where id='a0000000-0000-4000-8000-000000000002';

-- the customer orders from it
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
create temp table ord(id uuid) on commit preserve rows; grant all on ord to authenticated;
insert into ord select public.create_store_order('a0000000-0000-4000-8000-000000000002', '99999999-9999-4999-8999-999999999999', gen_random_uuid(), '• 2 × عصير برتقال — 8,000 ل.س للوحدة (الإجمالي 16,000 ل.س)', false, 0);
do $$ begin
  assert (select store_id from public.chk_orders where id=(select id from ord))='a0000000-0000-4000-8000-000000000002', 'order tied to the shop';
  assert (select store_status from public.chk_orders where id=(select id from ord)) is null, 'no shop-side status';
  assert public.create_store_order('a0000000-0000-4000-8000-000000000002', '99999999-9999-4999-8999-999999999999', gen_random_uuid(), 'again', false, 0)=(select id from ord), 'a retry returns the same order';
end $$;
-- the administrator prices and sends; a driver accepts and starts (done by the ordinary functions in production)
reset role;
update public.orders set delivery_quote_set_at=now(), status='searching' where id=(select id from ord);
insert into public.order_events(order_id,actor_id,event_type) values ((select id from ord),'33333333-3333-3333-3333-333333333333','offers_dispatched');
set role authenticated; set request.jwt.claim.sub='44444444-4444-4444-4444-444444444444';
do $$ begin assert (select count(*) from public.driver_store_phones() where order_id=(select id from ord))=0, 'no shop number before accepting'; end $$;
reset role;
update public.orders set driver_id='44444444-4444-4444-4444-444444444444', status='accepted', accepted_at=now() where id=(select id from ord);
insert into public.order_events(order_id,actor_id,event_type) values ((select id from ord),'44444444-4444-4444-4444-444444444444','driver_accepted');
update public.orders set status='shopping' where id=(select id from ord);
set role authenticated; set request.jwt.claim.sub='44444444-4444-4444-4444-444444444444';
do $$ declare o uuid := (select id from ord); begin
  assert (select phone from public.driver_store_phones() where order_id=o)='+963944555666', 'the driver reads the shop number after accepting';
  assert public.record_order_purchase(o, 15500)='shopping', 'driver records what he paid';
  assert public.record_order_purchase(o, 16000)='shopping', 'driver corrects the amount';
  perform public.store_mark_order_picked(o);
  assert (select status from public.chk_orders where id=o)='purchased', 'purchased';
  assert (select purchase_amount_minor from public.chk_orders where id=o)=16000, 'amount saved';
  assert (select store_status from public.chk_orders where id=o)='picked', 'picked';
end $$;
-- another user reads no shop number; a stranger cannot confirm someone else's order
set request.jwt.claim.sub='55555555-5555-5555-5555-555555555555';
do $$ begin
  assert (select count(*) from public.driver_store_phones())=0, 'a stranger reads no shop numbers';
  begin perform public.store_mark_order_picked((select id from ord)); assert false, 'stranger confirmed pickup';
  exception when raise_exception then if sqlerrm like 'stranger%' then raise; end if; end;
end $$;
reset role;
do $$ declare o uuid := (select id from ord); begin
  -- who was told what, for the new order
  assert (select body from public.notifications where order_id=o and recipient_id='11111111-1111-1111-1111-111111111111' and event_type='store_picked') like '%عصائر أبو عدي%', 'customer told the order was collected from the shop';
  assert exists (select 1 from public.notifications where order_id=o and recipient_id='33333333-3333-3333-3333-333333333333' and event_type='store_picked_admin'), 'admin told of the pickup';
  assert exists (select 1 from public.notifications where order_id=o and recipient_id='11111111-1111-1111-1111-111111111111' and event_type='driver_accepted'), 'customer told a driver accepted (ordinary notification)';
  assert not exists (select 1 from public.notifications where order_id=o and event_type in ('store_order_new','store_unanswered','store_driver_assigned','store_both_accepted','store_accepted','store_ready','store_order_cancelled')), 'no shop-owner notifications for the new order';
  assert not exists (select 1 from public.notifications where order_id=o and recipient_id='22222222-2222-2222-2222-222222222222'), 'the former owner is told nothing';
  assert (select store_released_at from public.orders where id=o) is null, 'nothing is released to a shop';
  -- once delivered the shop number is no longer readable
  update public.orders set status='delivered' where id=o;
end $$;
set role authenticated; set request.jwt.claim.sub='44444444-4444-4444-4444-444444444444';
do $$ begin assert (select count(*) from public.driver_store_phones() where order_id=(select id from ord))=0, 'no shop number after delivery'; end $$;
-- an ordinary order is untouched: record + confirm as before
reset role;
insert into public.orders(id,customer_id,driver_id,status,request_text) values ('c0000000-0000-4000-8000-000000000001','11111111-1111-1111-1111-111111111111','44444444-4444-4444-4444-444444444444','shopping','خبز');
set role authenticated; set request.jwt.claim.sub='44444444-4444-4444-4444-444444444444';
do $$ begin
  assert public.record_order_purchase('c0000000-0000-4000-8000-000000000001', 5000)='shopping', 'ordinary order: amount';
  perform public.confirm_order_purchase('c0000000-0000-4000-8000-000000000001');
  assert (select status from public.chk_orders where id='c0000000-0000-4000-8000-000000000001')='purchased', 'ordinary order: purchased';
  begin perform public.store_mark_order_picked('c0000000-0000-4000-8000-000000000001'); assert false, 'ordinary order through the shop pickup';
  exception when raise_exception then if sqlerrm like 'ordinary order through%' then raise; end if; end;
end $$;
SQL
echo "orders_without_store_owner: all checks passed"
