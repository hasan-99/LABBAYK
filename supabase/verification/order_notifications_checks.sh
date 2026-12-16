#!/usr/bin/env bash
# Local check of migrations/20261216140000_order_notifications_for_every_step.sql.
# It first runs orders_without_store_owner_checks.sh (which builds the throwaway database no_owner_check and
# applies the migrations before this one), then applies this migration twice and checks who is told what.
# Usage: PGHOST=/tmp/pgsock PGPORT=54329 PGUSER=postgres bash supabase/verification/order_notifications_checks.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
bash "$here/orders_without_store_owner_checks.sh" >/dev/null
P="psql -v ON_ERROR_STOP=1 -q -t -A -o /dev/null -d no_owner_check"
$P <<'SQL'
-- what the real database has and the stub lacked
alter table public.orders add column if not exists is_urgent boolean not null default false,
  add column if not exists no_response_alerted_at timestamptz, add column if not exists customer_wait_alerted_at timestamptz;
create table if not exists public.push_tokens(user_id uuid, expo_push_token text, updated_at timestamptz default now());
-- like the real one: creating an order records «order_requested» with the customer as the actor
create or replace function private.create_customer_order(p_key uuid, p_addr uuid, p_text text, p_urgent boolean, p_pts integer) returns uuid language plpgsql security definer set search_path='' as $f$
declare v uuid; begin select id into v from public.orders where customer_id=auth.uid() and idempotency_key=p_key; if v is not null then return v; end if;
  insert into public.orders(customer_id,address_id,request_text,idempotency_key) values (auth.uid(),p_addr,p_text,p_key) returning id into v;
  insert into public.order_events(order_id,actor_id,event_type) values (v,auth.uid(),'order_requested'); return v; end $f$;
create function public.create_plain_order(p_text text) returns uuid language sql security definer set search_path='' as $f$ select private.create_customer_order(gen_random_uuid(), gen_random_uuid(), p_text, false, 0) $f$;
grant execute on function public.create_plain_order(text) to authenticated;
SQL
$P -f "$here/../migrations/20261216140000_order_notifications_for_every_step.sql"
$P -f "$here/../migrations/20261216140000_order_notifications_for_every_step.sql"
$P <<'SQL'
create trigger order_offer_notification after insert or update of status on public.order_offers for each row execute function private.notify_driver_offer();
-- 1 customer, 3 admin, 4 driver, 5 other user; shop a…02 «عصائر أبو عدي» (no owner, number +963944555666)
create temp table t(k text primary key, id uuid) on commit preserve rows; grant all on t to authenticated;
set role authenticated; set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
-- a shop order and an ordinary one in the same transaction: the shop's name must not leak into the second
begin;
insert into t select 'shop', public.create_store_order('a0000000-0000-4000-8000-000000000002', gen_random_uuid(), gen_random_uuid(), '• 1 × كوكتيل', false, 0);
insert into t select 'plain', public.create_plain_order('ربطة خبز');
commit;
reset role;
do $$ declare s uuid := (select id from t where k='shop'); p uuid := (select id from t where k='plain'); a uuid := '33333333-3333-3333-3333-333333333333'; c uuid := '11111111-1111-1111-1111-111111111111'; d uuid := '44444444-4444-4444-4444-444444444444'; n int;
begin
  assert (select title from public.notifications where order_id=s and recipient_id=a and event_type='order_requested')='طلب جديد من محل', 'admin: new shop order title';
  assert (select body from public.notifications where order_id=s and recipient_id=a and event_type='order_requested') like '%عصائر أبو عدي%', 'admin: new shop order names the shop';
  assert (select title from public.notifications where order_id=p and recipient_id=a and event_type='order_requested')='طلب جديد', 'admin: ordinary order keeps its text';
  assert not exists (select 1 from public.notifications where order_id in (s,p) and recipient_id=c), 'the customer is not told about his own new order';

  -- offers: the shop is named for the shop order only
  update public.orders set delivery_quote_set_at=now(), status='searching' where id in (s,p);
  insert into public.order_offers(order_id,driver_id,status,expires_at) values (s,d,'pending',now()+interval '2 minutes'),(p,d,'pending',now()+interval '2 minutes');
  assert (select body from public.notifications where order_id=s and recipient_id=d and event_type='offer_received') like 'الطلب من عصائر أبو عدي.%', 'driver: the offer names the shop';
  assert (select body from public.notifications where order_id=p and recipient_id=d and event_type='offer_received') not like '%الطلب من%', 'driver: ordinary offer unchanged';
end $$;
-- the driver's shops: an offer shows the shop without its number, a stranger sees nothing
set role authenticated; set request.jwt.claim.sub='44444444-4444-4444-4444-444444444444';
do $$ declare s uuid := (select id from t where k='shop'); p uuid := (select id from t where k='plain'); begin
  assert not exists (select 1 from public.driver_order_shops() where order_id=p), 'an ordinary order has no shop';
  assert (select name from public.driver_order_shops() where order_id=s)='عصائر أبو عدي', 'offer: shop name';
  assert (select phone from public.driver_order_shops() where order_id=s) is null, 'offer: no number before accepting';
end $$;
set request.jwt.claim.sub='55555555-5555-5555-5555-555555555555';
do $$ begin assert (select count(*) from public.driver_order_shops())=0, 'a stranger sees no shops'; end $$;
reset role;
do $$ declare s uuid := (select id from t where k='shop'); p uuid := (select id from t where k='plain'); a uuid := '33333333-3333-3333-3333-333333333333'; c uuid := '11111111-1111-1111-1111-111111111111'; d uuid := '44444444-4444-4444-4444-444444444444';
begin
  -- a driver refuses: the administrators hear it, the customer does not
  insert into public.order_events(order_id,actor_id,event_type) values (p,'55555555-5555-5555-5555-555555555555','driver_declined_offer');
  assert exists (select 1 from public.notifications where order_id=p and recipient_id=a and event_type='driver_declined_offer'), 'admin told of a refusal';
  assert not exists (select 1 from public.notifications where order_id=p and recipient_id=c and event_type='driver_declined_offer'), 'customer not told of a refusal';
  -- accepted, then the shop is hidden: the driver still reads its name and now its number
  update public.order_offers set status='accepted' where driver_id=d;
  update public.orders set driver_id=d, status='accepted', accepted_at=now() where id in (s,p);
  update public.stores set visible=false where id='a0000000-0000-4000-8000-000000000002';
end $$;
set role authenticated; set request.jwt.claim.sub='44444444-4444-4444-4444-444444444444';
do $$ declare s uuid := (select id from t where k='shop'); p uuid := (select id from t where k='plain'); begin
  assert (select name || '|' || area || '|' || phone from public.driver_order_shops() where order_id=s)='عصائر أبو عدي|الكسوة|+963944555666', 'accepted: name, area and number, even when the shop is hidden';
  assert (select count(*) from public.stores where id='a0000000-0000-4000-8000-000000000002')=0, 'the hidden shop is not in the public list';
end $$;
reset role;
update public.stores set visible=true where id='a0000000-0000-4000-8000-000000000002';
do $$ declare s uuid := (select id from t where k='shop'); p uuid := (select id from t where k='plain'); c uuid := '11111111-1111-1111-1111-111111111111'; d uuid := '44444444-4444-4444-4444-444444444444';
begin
  update public.orders set status='shopping' where id in (s,p);
  insert into public.order_events(order_id,actor_id,event_type) values (s,d,'shopping_started'),(p,d,'shopping_started');
  assert (select title from public.notifications where order_id=s and recipient_id=c and event_type='shopping_started')='السائق عم يشتري طلبك', 'customer: shopping started has a meaning';
  assert (select body from public.notifications where order_id=s and recipient_id=c and event_type='shopping_started') like '%عصائر أبو عدي%', 'customer: shopping at the shop';
  assert (select body from public.notifications where order_id=p and recipient_id=c and event_type='shopping_started')='السائق بدأ يشتري طلبك.', 'customer: ordinary shopping text';
end $$;
-- the driver types the amount and confirms: one notification for the customer, not three
set role authenticated; set request.jwt.claim.sub='44444444-4444-4444-4444-444444444444';
do $$ declare s uuid := (select id from t where k='shop'); p uuid := (select id from t where k='plain'); begin
  perform public.record_order_purchase(s, 12000); perform public.store_mark_order_picked(s);
  perform public.record_order_purchase(p, 5000); perform public.confirm_order_purchase(p);
end $$;
reset role;
do $$ declare s uuid := (select id from t where k='shop'); p uuid := (select id from t where k='plain'); a uuid := '33333333-3333-3333-3333-333333333333'; c uuid := '11111111-1111-1111-1111-111111111111'; d uuid := '44444444-4444-4444-4444-444444444444'; e bigint;
begin
  assert (select array_agg(event_type order by id) from public.notifications where order_id=s and recipient_id=c and id > (select max(id) from public.notifications where event_type='shopping_started'))=array['store_picked'], 'shop order: the customer gets one pickup notification';
  assert (select array_agg(event_type order by id) from public.notifications where order_id=p and recipient_id=c and id > (select max(id) from public.notifications where event_type='shopping_started'))=array['purchase_completed'], 'ordinary order: the customer gets one purchase notification';
  assert not exists (select 1 from public.notifications where title='تحديث على الطلب' and order_id in (s,p)), 'no meaningless «تحديث على الطلب» along the way';
  -- delivered: the accounting goes to the administrators only, and the point's text is right from the start
  insert into public.order_events(order_id,actor_id,event_type) values (s,d,'delivery_confirmed'),(s,d,'cash_settled');
  insert into public.order_events(order_id,actor_id,event_type) values (s,d,'loyalty_point_earned') returning id into e;
  assert not exists (select 1 from public.notifications where order_id=s and recipient_id=c and event_type='cash_settled'), 'customer not told about the cash accounting';
  assert exists (select 1 from public.notifications where order_id=s and recipient_id=a and event_type='cash_settled'), 'admin told about the cash accounting';
  assert (select count(*) from public.notifications where source_event_id=e)=1 and (select title from public.notifications where source_event_id=e and recipient_id=c)='كسبت نقطة لَبّيك', 'the point goes to the customer alone, with its own text';
  assert (select title from public.notifications where order_id=s and recipient_id=c and event_type='delivery_confirmed')='تم تأكيد التسليم', 'delivery text unchanged';
  -- cancellation by the administrators still reaches the customer with the reason
  insert into public.order_events(order_id,actor_id,event_type,details) values (p,a,'admin_cancelled','{"reason":"المحل مسكّر"}');
  assert (select body from public.notifications where order_id=p and recipient_id=c and event_type='admin_cancelled') like '%المحل مسكّر%', 'cancel reason reaches the customer';
end $$;
-- an order nobody priced: one reminder after 5 minutes, to the administrators only
do $$ declare a uuid := '33333333-3333-3333-3333-333333333333'; c uuid := '11111111-1111-1111-1111-111111111111'; fresh uuid; waiting uuid; shopwait uuid; old uuid;
begin
  insert into public.orders(customer_id,status,request_text) values (c,'requested','جديد') returning id into fresh;
  insert into public.orders(customer_id,status,request_text,created_at) values (c,'requested','ناطر',now()-interval '6 minutes') returning id into waiting;
  insert into public.orders(customer_id,status,request_text,created_at,store_id) values (c,'requested','ناطر من محل',now()-interval '7 minutes','a0000000-0000-4000-8000-000000000002') returning id into shopwait;
  insert into public.orders(customer_id,status,request_text,created_at) values (c,'requested','قديم',now()-interval '3 days') returning id into old;
  assert private.flag_unanswered_orders()=2, 'two orders waiting for a price';
  assert (select title from public.notifications where order_id=waiting and recipient_id=a)='طلب ناطر تسعير', 'admin reminded';
  assert (select body from public.notifications where order_id=shopwait and recipient_id=a) like '%من عصائر أبو عدي%', 'the reminder names the shop';
  assert not exists (select 1 from public.notifications where order_id in (fresh,old)), 'a fresh order and a very old one are left alone';
  assert not exists (select 1 from public.notifications where order_id in (waiting,shopwait) and recipient_id=c), 'the customer is not reminded';
  assert private.flag_unanswered_orders()=0, 'reminded once only';
end $$;
SQL
echo "order_notifications: all checks passed"
