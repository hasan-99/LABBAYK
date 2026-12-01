#!/usr/bin/env bash
# Local check of migrations/20261201063038_app_feedback.sql against a throwaway PostgreSQL 16
# with minimal Supabase stubs (roles, auth.uid(), user_roles, driver_profiles, private.is_admin).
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
SQL
$P -f "$here/../migrations/20261201063038_app_feedback.sql"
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
delete from auth.users where id='11111111-1111-1111-1111-111111111111';
do $$ begin assert (select count(*) from public.app_feedback) = 1, 'feedback removed with the account'; end $$;
SQL
echo "app_feedback checks passed"
