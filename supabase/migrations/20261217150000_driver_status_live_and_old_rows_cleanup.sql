-- 1) Driver availability reaches the administration live.
--    The administration's screens already listen to changes of driver_profiles, but the table was
--    never broadcast, so "online / offline" only changed after a manual refresh. A change is sent
--    only to people allowed to read that row (the driver himself and administrators).
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'driver_profiles'
  ) then
    execute 'alter publication supabase_realtime add table public.driver_profiles';
  end if;
exception when undefined_object then
  raise notice 'publication supabase_realtime does not exist here; driver availability stays on manual refresh';
end;
$$;

-- 2) Old rows are removed every night.
--    Notifications and driver offers are written for every order to every driver, and nothing ever
--    removed them. What goes, 30 days after it was written:
--      - notifications (an unread "app feedback" alert stays: it marks feedback the administration
--        has not opened yet);
--      - offers of orders that were delivered or settled.
--    What stays: everything younger than 30 days, offers of open orders, offers of cancelled orders
--    (a driver's list of cancelled orders is built from them), and the orders and their events.
--    At most p_limit rows of each kind go per run, so a large backlog drains over several nights.
create or replace function private.cleanup_old_rows(p_limit integer default 50000)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cutoff timestamptz := now() - interval '30 days';
  v_limit integer := least(greatest(coalesce(p_limit, 50000), 1), 200000);
  v_notifications bigint;
  v_offers bigint;
begin
  with gone as (
    delete from public.notifications n
    where n.id in (
      select x.id from public.notifications x
      where x.created_at < v_cutoff
        and not (x.event_type = 'app_feedback' and x.read_at is null)
      order by x.id
      limit v_limit
    )
    returning 1
  )
  select count(*) into v_notifications from gone;

  with gone as (
    delete from public.order_offers f
    where f.id in (
      select x.id from public.order_offers x
      join public.orders o on o.id = x.order_id
      where x.created_at < v_cutoff
        and o.status in ('delivered', 'settled')
      limit v_limit
    )
    returning 1
  )
  select count(*) into v_offers from gone;

  return jsonb_build_object('notifications', v_notifications, 'offers', v_offers);
end;
$$;

revoke all on function private.cleanup_old_rows(integer) from public, anon, authenticated;

-- Every night at 04:15 Damascus time (01:15 UTC), when the app is quiet.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('cleanup-old-rows', '15 1 * * *', 'select private.cleanup_old_rows()');
exception when others then
  raise notice 'pg_cron is not available (%); old rows will not be removed automatically', sqlerrm;
end;
$$;

-- First run now, so the backlog starts draining without waiting for the night.
select private.cleanup_old_rows();
