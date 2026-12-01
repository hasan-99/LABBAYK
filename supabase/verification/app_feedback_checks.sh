#!/usr/bin/env bash
# Local check of migrations/20261201063038_app_feedback.sql and 20261201080924_admin_feedback_alerts.sql
# against a throwaway PostgreSQL 16 with minimal Supabase stubs (roles, auth.uid(), user_roles,
# driver_profiles, private.is_admin, and public.notifications as it is before these migrations).
# Usage: PGHOST=/tmp/pgsock PGPORT=54329 PGUSER=postgres bash supabase/verification/app_feedback_checks.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
psql -v ON_ERROR_STOP=1 -q -c "drop database if exists app_feedback_check" -c "create database app_feedback_check"
P="psql -v ON_ERROR_STOP=1 -q -d app_feedback_check"
$P <<'SQL'
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth; create schema private;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $f$;
grant usage on schema auth, private, public to authenticated;
grant execute on function auth.uid() to authenticated;
create table public.user_roles(user_id uuid, role text);
create table public.driver_profiles(user_id uuid, review_status text);
create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $f$ select exists(select 1 from public.user_roles where user_id=auth.uid() and role='super_admin') $f$;
grant execute on function private.is_admin() to authenticated;
insert into auth.users values ('11111111-1111-1111-1111-111111111111'),('22222222-2222-2222-2222-222222222222'),('33333333-3333-3333-3333-333333333333');
insert into public.user_roles values ('33333333-3333-3333-3333-333333333333','super_admin');
insert into public.driver_profiles values ('22222222-2222-2222-2222-222222222222','approved');
-- notifications as shipped by 20261110123006 + 20261123130351
create table public.orders(id uuid primary key);
create table public.order_events(id bigint primary key);
create table public.order_offers(id uuid primary key);
create table public.notifications (
  id bigint generated always as identity primary key,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  source_event_id bigint references public.order_events(id) on delete cascade,
  source_offer_id uuid references public.order_offers(id) on delete cascade,
  event_type text not null check (char_length(event_type) between 1 and 60),
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint notifications_source_or_announcement_check check (((source_event_id is null) <> (source_offer_id is null)) or (source_event_id is null and source_offer_id is null and order_id is null and event_type = 'app_announcement'))
);
create unique index notifications_event_recipient_unique on public.notifications(recipient_id,source_event_id) where source_event_id is not null;
alter table public.notifications enable row level security;
create policy notifications_select_own on public.notifications for select to authenticated using (recipient_id=(select auth.uid()));
grant select on public.notifications to authenticated;
-- stand-in for the push triggers: counts how many alerts would be pushed
create table public.push_log(notification_id bigint);
create function private.fake_push() returns trigger language plpgsql security definer set search_path='' as $f$ begin insert into public.push_log values (new.id); return new; end $f$;
create trigger notification_push after insert on public.notifications for each row execute function private.fake_push();
insert into public.order_events values (1);
insert into public.notifications(recipient_id, source_event_id, event_type, title, body) values ('33333333-3333-3333-3333-333333333333', 1, 'order_disputed', 'قضية دعم جديدة', 'نص');
insert into public.notifications(recipient_id, event_type, title, body) values ('11111111-1111-1111-1111-111111111111', 'app_announcement', 'تحديث', 'نص');
SQL
$P -f "$here/../migrations/20261201063038_app_feedback.sql"
$P -f "$here/../migrations/20261201080924_admin_feedback_alerts.sql"
$P <<'SQL'
set role authenticated;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
select public.submit_app_feedback('aaaaaaaa-0000-4000-8000-000000000001','problem','الصفحة ما عم تفتح عندي','1.0.3','android') as id1 \gset
do $$ begin
  assert (select public.submit_app_feedback('aaaaaaaa-0000-4000-8000-000000000001','problem','الصفحة ما عم تفتح عندي','1.0.3','android')) is not null;
  assert (select count(*) from public.app_feedback) = 0, 'a customer must not read feedback';
  begin perform public.submit_app_feedback(gen_random_uuid(),'problem','short'); assert false, 'short message accepted'; exception when others then assert sqlerrm like '%10 to 1000%', sqlerrm; end;
  begin perform public.submit_app_feedback(gen_random_uuid(),'spam','long enough message'); assert false; exception when others then assert sqlerrm like '%category%', sqlerrm; end;
  begin insert into public.app_feedback(user_id,client_key,category,message,user_role) values (auth.uid(),gen_random_uuid(),'problem','direct insert attempt','customer'); assert false; exception when insufficient_privilege then null; end;
  for i in 2..5 loop perform public.submit_app_feedback(gen_random_uuid(),'suggestion','اقتراح رقم '||i); end loop;
  begin perform public.submit_app_feedback(gen_random_uuid(),'suggestion','اقتراح سادس بنفس الساعة'); assert false; exception when others then assert sqlerrm like '%rate limit%', sqlerrm; end;
end $$;
set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
select public.submit_app_feedback(gen_random_uuid(),'suggestion','اقتراح من السائق المعتمد','1.0.3','bogus');
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
do $$ begin
  assert (select count(*) from public.app_feedback) = 6, 'admin reads all rows; the retry did not duplicate';
  assert (select user_role from public.app_feedback where user_id='22222222-2222-2222-2222-222222222222') = 'driver';
  assert (select platform from public.app_feedback where user_id='22222222-2222-2222-2222-222222222222') is null, 'unknown platform stored as null';
end $$;
reset role; set role anon;
do $$ begin perform public.submit_app_feedback(gen_random_uuid(),'problem','anon tries to send'); assert false; exception when insufficient_privilege then null; end $$;
reset role;
-- ---------- admin alerts ----------
do $$ begin
  assert (select count(*) from public.notifications where event_type='app_feedback') = 6, 'one alert per feedback for the only admin';
  assert (select count(*) from public.push_log l join public.notifications n on n.id=l.notification_id where n.event_type='app_feedback') = 6, 'alerts go through the push triggers';
  assert (select title from public.notifications n join public.app_feedback f on f.id=n.source_feedback_id where f.user_id='11111111-1111-1111-1111-111111111111' and f.category='problem') = 'مشكلة جديدة من مستخدم';
  assert (select body from public.notifications n join public.app_feedback f on f.id=n.source_feedback_id where f.user_id='22222222-2222-2222-2222-222222222222') like 'سائق: %';
  assert (select count(*) from public.notifications where event_type='order_disputed') = 1, 'existing alerts untouched';
  assert (select count(*) from public.notifications where event_type='app_announcement') = 1, 'existing announcements untouched';
end $$;
-- an admin's own feedback does not alert themselves; a long message is shortened
set role authenticated;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
select public.submit_app_feedback(gen_random_uuid(),'suggestion','اقتراح من الإدارة نفسها');
set request.jwt.claim.sub='22222222-2222-2222-2222-222222222222';
select public.submit_app_feedback(gen_random_uuid(),'problem',repeat('كلمة ', 150));
reset role;
do $$ begin
  assert (select count(*) from public.app_feedback where user_role='admin') = 1;
  assert not exists (select 1 from public.notifications n join public.app_feedback f on f.id=n.source_feedback_id where f.user_role='admin'), 'no self alert';
  assert (select max(char_length(body)) from public.notifications where event_type='app_feedback') <= 150, 'body is a short excerpt';
end $$;
-- the constraint still rejects malformed rows
do $$ begin
  begin insert into public.notifications(recipient_id, event_type, title, body) values ('33333333-3333-3333-3333-333333333333','order_disputed','x','y'); assert false, 'sourceless order alert accepted'; exception when check_violation then null; end;
  begin insert into public.notifications(recipient_id, source_feedback_id, event_type, title, body) select '33333333-3333-3333-3333-333333333333', id, 'order_disputed', 'x', 'y' from public.app_feedback limit 1; assert false, 'feedback alert with wrong type accepted'; exception when check_violation then null; end;
end $$;
-- only the admin reads their alerts, and can mark them read in one call
set role authenticated;
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin assert (select count(*) from public.notifications where event_type='app_feedback') = 0, 'customer sees no admin alerts'; end $$;
select public.mark_app_feedback_alerts_read() as customer_marked;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
do $$ declare n int; begin
  assert (select count(*) from public.notifications where event_type='app_feedback' and read_at is null) = 7;
  n := public.mark_app_feedback_alerts_read();
  assert n = 7, format('marked %s', n);
  assert (select count(*) from public.notifications where event_type='app_feedback' and read_at is null) = 0;
  assert (select read_at from public.notifications where event_type='order_disputed') is null, 'other alerts stay unread';
end $$;
reset role;
delete from auth.users where id='11111111-1111-1111-1111-111111111111';
do $$ begin
  assert (select count(*) from public.app_feedback) = 3, 'feedback removed with the account';
  assert (select count(*) from public.notifications where event_type='app_feedback') = 2, 'their alerts removed too';
end $$;
SQL
echo "app_feedback checks passed"
