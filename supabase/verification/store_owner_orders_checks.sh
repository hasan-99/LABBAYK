#!/usr/bin/env bash
# Local check of migrations/20261207100000_store_owner_orders.sql against a throwaway PostgreSQL with minimal
# Supabase stubs (auth, roles, orders, profiles, notifications, order_events, create_customer_order).
# Usage: PGHOST=/tmp/pgsock PGPORT=54329 PGUSER=postgres bash supabase/verification/store_owner_orders_checks.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
psql -v ON_ERROR_STOP=1 -q -c "drop database if exists store_owner_check" -c "create database store_owner_check"
P="psql -v ON_ERROR_STOP=1 -q -d store_owner_check"
$P <<'SQL'
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth; create schema private;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $f$;
grant usage on schema auth, private, public to authenticated, anon;
grant execute on function auth.uid() to authenticated;
create table public.user_roles(user_id uuid, role text);
create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $f$ select exists(select 1 from public.user_roles where user_id=auth.uid() and role='super_admin') $f$;
grant execute on function private.is_admin() to authenticated;
create table public.profiles(id uuid primary key, display_name text);
create table public.driver_profiles(user_id uuid primary key, phone_e164 text, review_status text);
create table public.orders(id uuid primary key default gen_random_uuid(), customer_id uuid, driver_id uuid, address_id uuid, request_text text, status text default 'requested', delivery_quote_set_at timestamptz, purchase_amount_minor bigint, budget_ceiling_minor bigint, purchase_approved_at timestamptz, purchased_at timestamptz, idempotency_key uuid, created_at timestamptz default now());
create table public.order_events(id bigint generated always as identity primary key, order_id uuid references public.orders(id) on delete cascade, actor_id uuid, event_type text not null, details jsonb not null default '{}', created_at timestamptz default now());
create table public.notifications(id bigint generated always as identity primary key, recipient_id uuid not null, order_id uuid, source_event_id bigint, source_offer_id uuid, event_type text not null, title text not null, body text not null, read_at timestamptz);
create unique index n_u on public.notifications(recipient_id, source_event_id) where source_event_id is not null;
grant select on public.notifications to authenticated;
create function private.create_customer_order(p_key uuid, p_addr uuid, p_text text, p_urgent boolean, p_pts integer) returns uuid language plpgsql security definer set search_path='' as $f$
declare v uuid; begin select id into v from public.orders where customer_id=auth.uid() and idempotency_key=p_key; if v is not null then return v; end if; insert into public.orders(customer_id,address_id,request_text,idempotency_key) values (auth.uid(),p_addr,p_text,p_key) returning id into v; return v; end $f$;
create function private.record_order_purchase(p_order_id uuid,p_purchase_amount_minor bigint) returns text language plpgsql security definer set search_path='' as $f$ begin return 'old'; end $f$;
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
$P -f "$here/../migrations/20261206120000_partner_stores.sql"
$P -f "$here/../migrations/20261207100000_store_owner_orders.sql"
$P -f "$here/../migrations/20261208100000_store_owner_followups.sql"
$P -f "$here/../migrations/20261208110000_store_cancel_alert_and_additions.sql"
$P -f "$here/../migrations/20261209100000_store_flow_fixes.sql"
$P -f "$here/../migrations/20261209120000_store_contacts.sql"
$P -f "$here/../migrations/20261209130000_store_owner_phone.sql"
$P -f "$here/../migrations/20261209140000_store_order_history.sql"
$P -c "create view public.chk_orders as select * from public.orders; grant select on public.chk_orders to authenticated;"
$P <<'SQL'
set role authenticated;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
insert into public.stores(id,name,kind,area) values ('a0000000-0000-4000-8000-000000000001','مأكولات خلفية','restaurant','باب توما');
-- a store cannot be visible without an owner
do $$ begin
  begin update public.stores set visible=true where id='a0000000-0000-4000-8000-000000000001'; assert false, 'visible without owner must fail';
  exception when raise_exception then if sqlerrm like 'visible without%' then raise; end if; end;
end $$;
-- admin issues an invite; the owner redeems it
create temp table inv(code text) on commit preserve rows; grant all on inv to authenticated;
insert into inv select public.admin_create_store_invite('a0000000-0000-4000-8000-000000000001');
do $$ begin assert (select code ~ '^[0-9A-F]{12}$' from inv), 'invite code format'; end $$;
-- non-admin cannot issue
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin begin perform public.admin_create_store_invite('a0000000-0000-4000-8000-000000000001'); assert false, 'customer issued invite';
  exception when raise_exception then if sqlerrm like 'customer issued%' then raise; end if; end; end $$;
-- wrong code fails, driver cannot redeem, owner redeems (with dashes/lowercase tolerated)
do $$ begin begin perform public.redeem_store_invite('ZZZZ-ZZZZ-ZZZZ'); assert false, 'bad code accepted';
  exception when raise_exception then if sqlerrm like 'bad code%' then raise; end if; end; end $$;
set request.jwt.claim.sub='44444444-4444-4444-4444-444444444444';
do $$ declare c text; begin select code into c from inv; begin perform public.redeem_store_invite(c); assert false, 'driver redeemed';
  exception when raise_exception then if sqlerrm like 'driver redeemed%' then raise; end if; end; end $$;
set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
do $$ declare c text; begin select substr(lower(code),1,4)||'-'||substr(lower(code),5,4)||'-'||substr(lower(code),9,4) into c from inv;
  assert public.redeem_store_invite(c) = 'مأكولات خلفية', 'redeem returns the store name'; end $$;
set request.jwt.claim.sub='55555555-5555-5555-5555-555555555555';
do $$ declare c text; begin select code into c from inv; begin perform public.redeem_store_invite(c); assert false, 'invite reused';
  exception when raise_exception then if sqlerrm like 'invite reused%' then raise; end if; end; end $$;
-- the owner can see own store; strangers cannot (hidden store)
set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
do $$ begin assert (select count(*) from public.stores)=1, 'owner sees own store'; assert (select count(*) from public.store_owners)=1, 'owner sees own link'; end $$;
set request.jwt.claim.sub='55555555-5555-5555-5555-555555555555';
do $$ begin assert (select count(*) from public.stores)=0, 'stranger sees no hidden store'; assert (select count(*) from public.store_owners)=0, 'stranger sees no links'; end $$;
-- admin can now show it; items exist
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
update public.stores set visible=true, open_hour=0, close_hour=0 where id='a0000000-0000-4000-8000-000000000001';
insert into public.store_items(id,store_id,category,name,unit,emoji) values ('b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','شاورما','شاورما دجاج','سندويشة','🌯');
-- customer orders from the store
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
create temp table ord(id uuid) on commit preserve rows; grant all on ord to authenticated;
insert into ord select public.create_store_order('a0000000-0000-4000-8000-000000000001', gen_random_uuid(), gen_random_uuid(), '2 × شاورما دجاج', false, 0);
do $$ begin assert (select store_status from public.chk_orders where id=(select id from ord))='new', 'new store order'; end $$;
-- the owner sees nothing until the admin sets the quote
set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
do $$ begin assert (select count(*) from public.store_list_orders())=0, 'hidden before quote'; end $$;
reset role;
update public.orders set delivery_quote_set_at=now() where id=(select id from ord);
insert into public.order_events(order_id,actor_id,event_type) values ((select id from ord),'33333333-3333-3333-3333-333333333333','offers_dispatched');
set role authenticated; set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
do $$ begin
  assert (select count(*) from public.store_list_orders())=1, 'owner sees dispatched order';
  assert (select driver_name from public.store_list_orders()) is null, 'no driver yet';
  assert (select count(*) from public.notifications where recipient_id='22222222-2222-2222-2222-222222222222' and event_type='store_order_new')=1, 'owner notified of a new order';
end $$;
-- other users cannot answer
set request.jwt.claim.sub='55555555-5555-5555-5555-555555555555';
do $$ begin begin perform public.store_respond_order((select id from ord), true, 20::smallint, null); assert false, 'stranger answered';
  exception when raise_exception then if sqlerrm like 'stranger%' then raise; end if; end; end $$;
-- owner accepts; price not allowed before preparing
set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
do $$ begin begin perform public.store_mark_order_ready((select id from ord)); assert false, 'ready before accept';
  exception when raise_exception then if sqlerrm like 'ready before%' then raise; end if; end; end $$;
do $$ begin begin perform public.store_respond_order((select id from ord), true, 20::smallint, null, null); assert false, 'accepted without a price';
  exception when raise_exception then if sqlerrm like 'accepted without%' then raise; end if; end; end $$;
select public.store_respond_order((select id from ord), true, 20::smallint, null, 45000);
do $$ begin
  assert (select store_price_minor from public.chk_orders where id=(select id from ord))=45000, 'price saved when accepting';
  assert (select body from public.notifications where recipient_id='33333333-3333-3333-3333-333333333333' and event_type='store_accepted') like '%45,000%', 'admin told the store accepted';
  assert (select body from public.notifications where recipient_id='44444444-4444-4444-4444-444444444444' and event_type='store_accepted') is null, 'no driver yet';
  assert (select store_status from public.chk_orders where id=(select id from ord))='preparing', 'preparing';
  assert (select body from public.notifications where recipient_id='11111111-1111-1111-1111-111111111111' and event_type='store_accepted') like '%20 دقيقة%', 'customer told prep time';
  begin perform public.store_respond_order((select id from ord), false, null, 'x'); assert false, 'answered twice';
  exception when raise_exception then if sqlerrm like 'answered twice%' then raise; end if; end;
end $$;
-- a driver takes the order: owner sees name and phone
reset role; update public.orders set driver_id='44444444-4444-4444-4444-444444444444', status='accepted' where id=(select id from ord);
insert into public.order_events(order_id,actor_id,event_type) values ((select id from ord),'44444444-4444-4444-4444-444444444444','driver_accepted');
set role authenticated; set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
do $$ begin
  assert (select driver_name from public.store_list_orders())='أحمد', 'owner sees the driver name';
  assert (select driver_phone from public.store_list_orders())='+963944123456', 'owner sees the driver phone';
  assert exists (select 1 from public.notifications where recipient_id='22222222-2222-2222-2222-222222222222' and event_type='store_driver_assigned'), 'owner told a driver accepted';
  assert (select title from public.notifications where recipient_id='33333333-3333-3333-3333-333333333333' and event_type='store_both_accepted' and order_id=(select id from ord)) like '%المحل والسائق%', 'admin told both accepted';
end $$;
-- owner enters the price and marks ready; driver + customer are told
select public.store_mark_order_ready((select id from ord));
do $$ begin
  assert (select store_status from public.chk_orders where id=(select id from ord))='ready', 'ready';
  assert (select title from public.notifications where recipient_id='11111111-1111-1111-1111-111111111111' and event_type='store_ready')='طلبك جاهز', 'customer told ready';
  assert (select body from public.notifications where recipient_id='44444444-4444-4444-4444-444444444444' and event_type='store_ready') like '%45,000%', 'driver told the price';
end $$;
select public.store_mark_order_picked((select id from ord));
-- the owner cannot read the orders table directly (no address/phone)
do $$ begin begin perform count(*) from public.orders; assert (select count(*) from public.orders)=0, 'owner read orders directly';
  exception when insufficient_privilege then null; end; end $$;
-- pause and sold-out
select public.store_set_paused('a0000000-0000-4000-8000-000000000001', now() + interval '1 hour');
do $$ begin assert (select paused_until from public.stores) > now(), 'paused'; end $$;
select public.store_set_item_available('b0000000-0000-4000-8000-000000000001', false);
do $$ begin assert (select sold_out_until from public.store_items) > now(), 'sold out until later'; assert (select sold_out_until from public.store_items) < now()+interval '25 hours', 'sold out until 5am'; end $$;
do $$ begin begin perform public.store_set_paused('a0000000-0000-4000-8000-000000000001', now() + interval '9 days'); assert false, 'long pause';
  exception when raise_exception then if sqlerrm like 'long pause%' then raise; end if; end; end $$;
-- a paused store refuses new orders
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin begin perform public.create_store_order('a0000000-0000-4000-8000-000000000001', gen_random_uuid(), gen_random_uuid(), 'x', false, 0); assert false, 'paused store took an order';
  exception when raise_exception then if sqlerrm like 'paused store%' then raise; end if; end; end $$;
set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
select public.store_set_paused('a0000000-0000-4000-8000-000000000001', null);
select public.store_set_item_available('b0000000-0000-4000-8000-000000000001', true);
-- rejection reaches customer and admin
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
create temp table ord2(id uuid) on commit preserve rows; grant all on ord2 to authenticated;
insert into ord2 select public.create_store_order('a0000000-0000-4000-8000-000000000001', gen_random_uuid(), gen_random_uuid(), 'x', false, 0);
reset role; update public.orders set delivery_quote_set_at=now() where id=(select id from ord2);
insert into public.order_offers(order_id,driver_id,status,expires_at) values ((select id from ord2),'44444444-4444-4444-4444-444444444444','pending',now()+interval '5 minutes');
set role authenticated; set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
select public.store_respond_order((select id from ord2), false, null, 'خلص الصنف');
do $$ begin
  assert (select status from public.chk_orders where id=(select id from ord2))='cancelled', 'rejection cancels the order';
  assert (select store_reject_reason from public.chk_orders where id=(select id from ord2))='خلص الصنف', 'reason saved on the order';
  assert (select status from public.order_offers where order_id=(select id from ord2))='revoked', 'pending offer revoked';
  assert exists (select 1 from public.notifications where recipient_id='44444444-4444-4444-4444-444444444444' and order_id=(select id from ord2) and event_type='store_rejected'), 'offered driver told';
  assert (select count(*) from public.notifications where recipient_id='33333333-3333-3333-3333-333333333333' and event_type='store_rejected')=1, 'admin told of rejection';
  assert (select body from public.notifications where recipient_id='11111111-1111-1111-1111-111111111111' and event_type='store_rejected') like '%خلص الصنف%', 'customer told the reason';
end $$;
-- an unanswered order nags the owner and every administrator every 2 minutes
reset role;
create temp table ord3(id uuid) on commit preserve rows; grant all on ord3 to authenticated;
set role authenticated; set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into ord3 select public.create_store_order('a0000000-0000-4000-8000-000000000001', gen_random_uuid(), gen_random_uuid(), 'y', false, 0);
reset role;
update public.orders set delivery_quote_set_at=now()-interval '4 minutes' where id=(select id from ord3);
do $$ begin assert private.nag_unanswered_store_orders()=0, 'no nag before 5 minutes'; end $$;
update public.orders set delivery_quote_set_at=now()-interval '6 minutes' where id=(select id from ord3);
do $$ begin
  assert private.nag_unanswered_store_orders()=1, 'nag after 5 minutes';
  assert private.nag_unanswered_store_orders()=0, 'not again within 2 minutes';
  assert (select count(*) from public.notifications where order_id=(select id from ord3) and event_type='store_unanswered' and recipient_id in ('22222222-2222-2222-2222-222222222222','33333333-3333-3333-3333-333333333333'))=2, 'owner and admin nagged';
  assert not exists (select 1 from public.notifications where order_id=(select id from ord3) and recipient_id='11111111-1111-1111-1111-111111111111' and event_type='store_unanswered'), 'customer not nagged';
end $$;
update public.orders set store_last_nag_at=now()-interval '3 minutes' where id=(select id from ord3);
do $$ begin assert private.nag_unanswered_store_orders()=1, 'nag again after 2 minutes'; end $$;
-- the owner adds an item to an accepted order: text, store price and notifications update
reset role;
create temp table ord4(id uuid) on commit preserve rows; grant all on ord4 to authenticated;
set role authenticated; set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
insert into ord4 select public.create_store_order('a0000000-0000-4000-8000-000000000001', gen_random_uuid(), gen_random_uuid(), '1 × برغر', false, 0);
reset role; update public.orders set delivery_quote_set_at=now(), driver_id='44444444-4444-4444-4444-444444444444', status='accepted' where id=(select id from ord4);
set role authenticated; set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
do $$ begin begin perform public.store_add_order_item((select id from ord4), 'كولا', 5000); assert false, 'added before accepting';
  exception when raise_exception then if sqlerrm like 'added before%' then raise; end if; end; end $$;
select public.store_respond_order((select id from ord4), true, 20::smallint, null, 30000);
select public.store_add_order_item((select id from ord4), 'كولا', 5000);
do $$ begin
  assert (select store_price_minor from public.chk_orders where id=(select id from ord4))=35000, 'store price grew by the added item';
  assert (select request_text from public.chk_orders where id=(select id from ord4)) like '%➕ من المحل: كولا (5,000 ل.س)%', 'line appended to the order';
  assert (select body from public.notifications where recipient_id='11111111-1111-1111-1111-111111111111' and event_type='store_item_added') like '%35,000%', 'customer told the new total';
  assert exists (select 1 from public.notifications where recipient_id='44444444-4444-4444-4444-444444444444' and event_type='store_item_added'), 'driver told';
  assert exists (select 1 from public.notifications where recipient_id='33333333-3333-3333-3333-333333333333' and event_type='store_item_added'), 'admin told';
  begin perform public.store_add_order_item((select id from ord4), 'x', 5000); assert false, 'short text';
  exception when raise_exception then if sqlerrm like 'short text%' then raise; end if; end;
end $$;
-- once the driver recorded the purchase, nothing can be added
reset role; update public.orders set purchase_amount_minor=35000, status='shopping' where id=(select id from ord4);
set role authenticated; set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
do $$ begin begin perform public.store_add_order_item((select id from ord4), 'بطاطا', 3000); assert false, 'added after purchase';
  exception when raise_exception then if sqlerrm like 'added after%' then raise; end if; end; end $$;
-- the customer cancels while the owner prepares: the owner is told
reset role; update public.orders set status='cancelled', purchase_amount_minor=null where id=(select id from ord4);
insert into public.order_events(order_id,actor_id,event_type,details) values ((select id from ord4),'11111111-1111-1111-1111-111111111111','customer_cancelled','{"reason":"غيّرت رأيي"}');
do $$ begin assert (select body from public.notifications where recipient_id='22222222-2222-2222-2222-222222222222' and event_type='store_order_cancelled' and order_id=(select id from ord4)) like '%الزبون ألغى%', 'owner told of the cancellation'; end $$;
set role authenticated; set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
-- flow fixes: the owner rings once, when the order is priced (before any driver is online), never again
reset role;
create temp table ord5(id uuid, key uuid) on commit preserve rows; grant all on ord5 to authenticated;
insert into ord5 values (null, gen_random_uuid());
set role authenticated; set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
update ord5 set id = public.create_store_order('a0000000-0000-4000-8000-000000000001', key, gen_random_uuid(), 'z', false, 0);
-- cancelled before it was ever priced: the owner is not told about an order he never saw
reset role;
do $$ begin assert (select count(*) from public.notifications where recipient_id='22222222-2222-2222-2222-222222222222' and order_id=(select id from ord5))=0, 'nothing before the quote'; end $$;
insert into public.order_events(order_id,actor_id,event_type,details) values ((select id from ord5),'11111111-1111-1111-1111-111111111111','customer_cancelled','{"reason":"x"}');
do $$ begin assert (select count(*) from public.notifications where recipient_id='22222222-2222-2222-2222-222222222222' and order_id=(select id from ord5))=0, 'no cancel alert for an unseen order'; end $$;
update public.orders set status='requested' where id=(select id from ord5);
update public.orders set delivery_quote_set_at=now() where id=(select id from ord5);
insert into public.order_events(order_id,actor_id,event_type) values ((select id from ord5),'33333333-3333-3333-3333-333333333333','delivery_quote_set');
do $$ begin assert (select count(*) from public.notifications where recipient_id='22222222-2222-2222-2222-222222222222' and order_id=(select id from ord5) and event_type='store_order_new')=1, 'owner rings at the quote'; end $$;
insert into public.order_events(order_id,actor_id,event_type) values ((select id from ord5),'33333333-3333-3333-3333-333333333333','offers_dispatched');
do $$ begin assert (select count(*) from public.notifications where recipient_id='22222222-2222-2222-2222-222222222222' and order_id=(select id from ord5) and event_type='store_order_new')=1, 'a re-dispatch does not ring again'; end $$;
-- a retried request (same key) returns the same order even if the store has since been paused
update public.stores set paused_until=now()+interval '1 hour' where id='a0000000-0000-4000-8000-000000000001';
set role authenticated; set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin assert public.create_store_order('a0000000-0000-4000-8000-000000000001', (select key from ord5), gen_random_uuid(), 'z', false, 0) = (select id from ord5), 'retry returns the same order'; end $$;
reset role; update public.stores set paused_until=null where id='a0000000-0000-4000-8000-000000000001';
-- reminders stop after 2 hours
update public.orders set status='accepted', delivery_quote_set_at=now()-interval '3 hours', store_last_nag_at=null where id=(select id from ord5);
do $$ begin assert private.nag_unanswered_store_orders()=0, 'no reminders after 2 hours'; end $$;
set role authenticated; set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
-- store phone numbers: administrators only
reset role; set role authenticated; set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
insert into public.store_contacts(store_id, phone) values ('a0000000-0000-4000-8000-000000000001', '+963944123456');
do $$ begin begin insert into public.store_contacts(store_id, phone) values ('a0000000-0000-4000-8000-000000000002', 'abc'); assert false, 'bad phone accepted';
  exception when check_violation or foreign_key_violation then null; end; end $$;
do $$ begin assert (select count(*) from public.store_contacts)=1, 'admin reads the phone'; end $$;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin assert (select count(*) from public.store_contacts)=0, 'customer cannot read store phones'; end $$;
set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
do $$ begin assert (select count(*) from public.store_contacts)=0, 'owner cannot read the admin phone table'; end $$;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
-- owner's own phone: he sets it, admin reads it, others cannot
set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
select public.store_set_owner_phone('a0000000-0000-4000-8000-000000000001', '0944123456');
do $$ begin assert (select phone from public.store_owners where user_id='22222222-2222-2222-2222-222222222222')='0944123456', 'owner reads his phone'; end $$;
do $$ begin begin perform public.store_set_owner_phone('a0000000-0000-4000-8000-000000000001', 'abc'); assert false, 'bad owner phone accepted';
  exception when others then if sqlerrm like '%accepted%' then raise; end if; end; end $$;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin begin perform public.store_set_owner_phone('a0000000-0000-4000-8000-000000000001', '0999999999'); assert false, 'stranger set the phone';
  exception when others then if sqlerrm like '%stranger%' then raise; end if; end; end $$;
do $$ begin assert (select count(*) from public.store_owners where phone is not null)=0, 'customer cannot read owner phones'; end $$;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
do $$ begin assert (select phone from public.store_owners where user_id='22222222-2222-2222-2222-222222222222')='0944123456', 'admin reads the owner phone'; end $$;
-- order history: finished orders of his own store only
reset role; update public.orders set status='delivered', store_status='picked', store_price_minor=5000 where id=(select id from ord5);
set role authenticated; set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
do $$ begin assert (select count(*) from public.store_order_history() where order_id=(select id from ord5))=1, 'owner sees a finished order in history'; end $$;
do $$ begin assert (select count(*) from public.store_order_history(now()+interval '1 day') where order_id=(select id from ord5))=1, 'p_before keeps orders older than the cursor'; end $$;
do $$ begin assert (select count(*) from public.store_order_history(now()-interval '1 hour'))=0, 'p_before cuts newer orders'; end $$;
do $$ begin assert (select count(*) from public.store_order_history() where driver_phone is not null)=0, 'history has no driver phone'; end $$;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin assert (select count(*) from public.store_order_history())=0, 'customer sees no store history'; end $$;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
-- unlinking the only owner hides the store
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
delete from public.store_owners where user_id='22222222-2222-2222-2222-222222222222';
do $$ begin assert (select visible from public.stores)=false, 'store hidden when the last owner is unlinked'; end $$;
SQL
echo "store owner orders: all checks passed"
