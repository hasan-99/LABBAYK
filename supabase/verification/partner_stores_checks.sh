#!/usr/bin/env bash
# Local check of migrations/20261206120000_partner_stores.sql against a throwaway PostgreSQL 16
# with minimal Supabase stubs (roles, auth.uid(), user_roles, private.is_admin).
# Usage: PGHOST=/tmp/pgsock PGPORT=54329 PGUSER=postgres bash supabase/verification/partner_stores_checks.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
psql -v ON_ERROR_STOP=1 -q -c "drop database if exists partner_stores_check" -c "create database partner_stores_check"
P="psql -v ON_ERROR_STOP=1 -q -d partner_stores_check"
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
insert into auth.users values ('11111111-1111-1111-1111-111111111111'),('33333333-3333-3333-3333-333333333333');
insert into public.user_roles values ('33333333-3333-3333-3333-333333333333','super_admin');
SQL
$P -f "$here/../migrations/20261206120000_partner_stores.sql"
$P <<'SQL'
-- ---------- admin builds a catalogue ----------
set role authenticated;
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
insert into public.stores(id,name,kind,area,visible) values
  ('a0000000-0000-4000-8000-000000000001','بزورية الرفاعي','bazouriya','الميدان · دمشق',true),
  ('a0000000-0000-4000-8000-000000000002','مخبز مخفي','bakery','القصاع · دمشق',false);
insert into public.store_items(id,store_id,category,name,unit,emoji) values
  ('b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','سمنة','سمنة عربية','علبة','🧈'),
  ('b0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000002','خبز','صمون','كيس','🥖');
insert into public.store_offers(store_id,item_id,need,reward) values
  ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001',2,'هدية');                                   -- active, no end
insert into public.store_offers(store_id,item_id,need,reward,ends_at) values
  ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001',3,'بزر هدية', now() - interval '1 day');     -- expired
insert into public.store_offers(store_id,item_id,need,reward,active) values
  ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001',1,'موقوف', false);                          -- paused
insert into public.store_offers(store_id,item_id,need,reward) values
  ('a0000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-000000000002',1,'مخفي');                                  -- hidden store
do $$ begin
  assert (select count(*) from public.stores) = 2, 'admin sees both stores';
  assert (select count(*) from public.store_offers) = 4, 'admin sees every offer';
  assert (select created_by from public.stores limit 1) = '33333333-3333-3333-3333-333333333333', 'created_by defaults to the admin';
end $$;
-- ---------- customer reads only what is visible ----------
set request.jwt.claim.sub='11111111-1111-1111-1111-111111111111';
do $$ begin
  assert (select count(*) from public.stores) = 1, 'customer sees only the visible store';
  assert (select name from public.stores) = 'بزورية الرفاعي';
  assert (select count(*) from public.store_items) = 1, 'customer sees only items of visible stores';
  assert (select count(*) from public.store_offers) = 1, 'customer sees only the active, non-expired offer';
  assert (select reward from public.store_offers) = 'هدية';
end $$;
-- ---------- customer cannot write ----------
do $$ begin
  begin insert into public.stores(name,kind,area) values ('x','other','y'); assert false, 'customer inserted a store'; exception when insufficient_privilege then null; end;
  update public.stores set name='hacked'; assert not found, 'customer updated a store (rows changed)';
  delete from public.store_items; assert not found, 'customer deleted items (rows changed)';
  update public.store_offers set reward='free car'; assert not found, 'customer updated an offer';
end $$;
-- ---------- validation (as admin) ----------
set request.jwt.claim.sub='33333333-3333-3333-3333-333333333333';
do $$ begin
  begin insert into public.stores(name,kind,area) values ('  ','other','y'); assert false, 'blank name accepted'; exception when check_violation then null; end;
  begin insert into public.stores(name,kind,area) values ('x','pharmacy','y'); assert false, 'unknown kind accepted'; exception when check_violation then null; end;
  begin insert into public.stores(name,kind,area,tags) values ('x','other','y', array['1','2','3','4','5','6','7','8','9']); assert false, '9 tags accepted'; exception when check_violation then null; end;
  begin insert into public.stores(name,kind,area,tags) values ('x','other','y', array[repeat('ا',25)]); assert false, 'long tag accepted'; exception when check_violation then null; end;
  begin insert into public.stores(name,kind,area,icon) values ('x','other','y','rocket'); assert false, 'unknown icon accepted'; exception when check_violation then null; end;
  begin insert into public.stores(name,kind,area,open_hour) values ('x','other','y',24); assert false, 'hour 24 accepted'; exception when check_violation then null; end;
  begin insert into public.store_offers(store_id,item_id,need,reward) values ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001',0,'x'); assert false, 'need 0 accepted'; exception when check_violation then null; end;
  begin insert into public.store_offers(store_id,item_id,need,reward) values ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001',11,'x'); assert false, 'need 11 accepted'; exception when check_violation then null; end;
  begin insert into public.store_offers(store_id,item_id,need,reward) values ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000002',1,'x'); assert false, 'offer on another store item accepted'; exception when others then assert sqlerrm like '%same store%', sqlerrm; end;
end $$;
-- updated_at moves
do $$ declare t1 timestamptz; t2 timestamptz; begin
  select updated_at into t1 from public.stores where id='a0000000-0000-4000-8000-000000000001';
  perform pg_sleep(0.05);
  update public.stores set sort_order=5 where id='a0000000-0000-4000-8000-000000000001';
  select updated_at into t2 from public.stores where id='a0000000-0000-4000-8000-000000000001';
  assert t2 > t1, 'updated_at not touched';
end $$;
-- ---------- cascades ----------
delete from public.store_items where id='b0000000-0000-4000-8000-000000000001';
do $$ begin assert (select count(*) from public.store_offers where store_id='a0000000-0000-4000-8000-000000000001') = 0, 'deleting an item removes its offers'; end $$;
delete from public.stores where id='a0000000-0000-4000-8000-000000000002';
do $$ begin assert (select count(*) from public.store_items) = 0 and (select count(*) from public.store_offers) = 0, 'deleting a store removes items and offers'; end $$;
-- ---------- anon ----------
reset role; set role anon;
do $$ begin
  begin perform count(*) from public.stores; assert false, 'anon read stores'; exception when insufficient_privilege then null; end;
end $$;
reset role;
-- an admin deleting their account keeps the store (created_by -> null)
delete from auth.users where id='33333333-3333-3333-3333-333333333333';
do $$ begin assert (select count(*) from public.stores) = 1 and (select created_by from public.stores) is null, 'store survives its creator'; end $$;
SQL
echo "partner_stores checks passed"
