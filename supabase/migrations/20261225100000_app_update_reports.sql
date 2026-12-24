-- Which app version each phone runs, for the owner's statistics page ("إحصائيات تحديثات التطبيق").
--
-- Each phone tells its own state (report_app_update): the update it runs, the one it has downloaded and is
-- waiting to start, its last update error. It does so when something changed and otherwise once a day.
-- Nothing here is readable or writable from the app directly: the three tables have row level security on
-- and no policy. Phones write only through report_app_update (their own row), and only the app owner
-- reads, through owner_app_update_stats and owner_app_update_search.
--
-- The newest published update is learned from the phones themselves: the update server tells every phone
-- that asks which update is the newest for its platform, app version and channel, and the phone passes
-- that id and its publish time on. No Expo key is stored anywhere.

create table if not exists private.app_update_devices (
  device_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('android', 'ios')),
  os_version text,
  model text,
  app_version text not null default '',
  runtime_version text not null default '',
  channel text not null default '',
  update_id uuid,
  update_created_at timestamptz,
  embedded boolean not null default false,
  emergency boolean not null default false,
  pending_id uuid,
  seen_id uuid,
  state text not null default 'current' check (state in ('current', 'pending', 'downloading', 'failed')),
  blocked_by text,
  last_check_at timestamptz,
  failures integer not null default 0,
  last_error text,
  last_error_stage text,
  last_error_at timestamptz,
  last_activated_at timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  reports integer not null default 1
);
create index if not exists app_update_devices_user_idx on private.app_update_devices (user_id);
create index if not exists app_update_devices_seen_idx on private.app_update_devices (last_seen_at);
create index if not exists app_update_devices_update_idx on private.app_update_devices (update_id);
create index if not exists app_update_devices_offered_idx on private.app_update_devices (seen_id);
alter table private.app_update_devices enable row level security;
revoke all on private.app_update_devices from public, anon, authenticated;

-- One row per phone and update: when it was downloaded, when it started, or why it did not.
create table if not exists private.app_update_installs (
  device_id uuid not null references private.app_update_devices(device_id) on delete cascade,
  update_id uuid not null,
  downloaded_at timestamptz,
  download_ms integer,
  activated_at timestamptz,
  activated_via text,
  waited_ms bigint,
  failed_at timestamptz,
  failed_stage text,
  failed_reason text,
  primary key (device_id, update_id)
);
create index if not exists app_update_installs_update_idx on private.app_update_installs (update_id);
alter table private.app_update_installs enable row level security;
revoke all on private.app_update_installs from public, anon, authenticated;

-- Every update a phone has heard of from the update server, with its publish time. The newest confirmed
-- one per platform, app version and channel is "the latest update". A phone's word alone is not enough:
-- an update counts once an admin's phone has reported it or three different accounts have, so that no
-- single account can invent a "latest update" and make every phone look old.
create table if not exists private.app_update_releases (
  platform text not null,
  runtime_version text not null,
  channel text not null,
  update_id uuid not null,
  created_at timestamptz not null,
  first_reported_at timestamptz not null default now(),
  reported_by uuid,
  confirmed boolean not null default false,
  primary key (platform, runtime_version, channel, update_id)
);
alter table private.app_update_releases add column if not exists reported_by uuid;
alter table private.app_update_releases add column if not exists confirmed boolean not null default false;
create index if not exists app_update_releases_latest_idx on private.app_update_releases (platform, runtime_version, channel, created_at desc);
alter table private.app_update_releases enable row level security;
revoke all on private.app_update_releases from public, anon, authenticated;

-- Text from a phone, read without ever failing: a wrong value is simply nothing.
create or replace function private.app_update_uuid(p_text text) returns uuid
language sql immutable set search_path = '' as $$
  select case when p_text ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then p_text::uuid end
$$;
create or replace function private.app_update_time(p_text text) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare v_at timestamptz;
begin
  if p_text is null or p_text !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$' then return null; end if;
  v_at := p_text::timestamptz;
  -- A phone's clock can be wrong. A time in the future or long ago says nothing.
  if v_at > now() + interval '10 minutes' or v_at < now() - interval '3 years' then return null; end if;
  return v_at;
exception when others then
  return null;
end;
$$;
create or replace function private.app_update_number(p_text text, p_max bigint) returns bigint
language sql immutable set search_path = '' as $$
  select case when p_text ~ '^\d{1,15}$' and p_text::bigint <= p_max then p_text::bigint end
$$;
revoke all on function private.app_update_uuid(text) from public, anon, authenticated;
revoke all on function private.app_update_time(text) from public, anon, authenticated;
revoke all on function private.app_update_number(text, bigint) from public, anon, authenticated;

-- How the phones update, switched by the app owner without publishing anything:
--   classic  the updater as it was before this work (the default, and what a phone does when it cannot ask)
--   testers  the new updater on admins' phones only
--   smart    the new updater for everyone
-- `reports` off stops the phones from sending their update state.
create table if not exists private.app_update_settings (
  id boolean primary key default true check (id),
  mode text not null default 'classic' check (mode in ('classic', 'testers', 'smart')),
  reports boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into private.app_update_settings (id) values (true) on conflict do nothing;
alter table private.app_update_settings enable row level security;
revoke all on private.app_update_settings from public, anon, authenticated;

-- The mode for whoever asks.
create or replace function private.app_update_mode() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_build_object(
      'mode', case when s.mode = 'smart' or (s.mode = 'testers' and coalesce(private.is_admin(), false)) then 'smart' else 'classic' end,
      'reports', s.reports)
    from private.app_update_settings s where s.id), jsonb_build_object('mode', 'classic', 'reports', true))
$$;
revoke all on function private.app_update_mode() from public, anon, authenticated;

create or replace function public.get_app_update_mode() returns jsonb
language sql stable security definer set search_path = '' as $$
  select private.app_update_mode()
$$;
revoke all on function public.get_app_update_mode() from public;
grant execute on function public.get_app_update_mode() to anon, authenticated;

-- The owner's switch.
create or replace function public.owner_set_app_update_mode(p_mode text, p_reports boolean default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app_owner(auth.uid()) then
    raise exception 'Owner only' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('classic', 'testers', 'smart') then
    raise exception 'Unknown mode' using errcode = '22023';
  end if;
  insert into private.app_update_settings as s (id, mode, reports, updated_at, updated_by)
  values (true, p_mode, coalesce(p_reports, true), now(), auth.uid())
  on conflict (id) do update set mode = excluded.mode, reports = coalesce(p_reports, s.reports), updated_at = now(), updated_by = auth.uid();
  return (select jsonb_build_object('mode', s.mode, 'reports', s.reports, 'updated_at', s.updated_at) from private.app_update_settings s where s.id);
end;
$$;
revoke all on function public.owner_set_app_update_mode(text, boolean) from public, anon;
grant execute on function public.owner_set_app_update_mode(text, boolean) to authenticated;

-- The newest update known for one platform, app version and channel.
create or replace function private.app_update_latest(p_platform text, p_runtime text, p_channel text)
returns table (update_id uuid, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.update_id, r.created_at
  from private.app_update_releases r
  where r.platform = p_platform and r.runtime_version = p_runtime and r.channel = p_channel
    and r.confirmed and r.created_at <= now() + interval '10 minutes'
  order by r.created_at desc, r.update_id
  limit 1
$$;
revoke all on function private.app_update_latest(text, text, text) from public, anon, authenticated;

-- A phone reports its own state. Answers with the newest update known for that phone, so a phone that is
-- behind can look for it at once instead of waiting for its next regular look.
create or replace function public.report_app_update(p_device_id uuid, p_report jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_platform text;
  v_runtime text;
  v_channel text;
  v_update uuid;
  v_update_at timestamptz;
  v_embedded boolean;
  v_pending uuid;
  v_seen uuid;
  v_seen_at timestamptz;
  v_state text;
  v_error text;
  v_events jsonb;
  v_event jsonb;
  v_event_id uuid;
  v_event_at timestamptz;
  v_type text;
  v_activated_at timestamptz;
  v_owner uuid;
  v_last timestamptz;
  v_latest record;
  v_admin boolean;
  v_release uuid;
  v_release_at timestamptz;
  v_known boolean;
begin
  if v_user is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if p_device_id is null or p_report is null or jsonb_typeof(p_report) <> 'object' or length(p_report::text) > 8000 then
    raise exception 'Invalid report' using errcode = '22023';
  end if;
  v_platform := p_report->>'platform';
  if v_platform is null or v_platform not in ('android', 'ios') then
    raise exception 'Invalid report' using errcode = '22023';
  end if;
  v_runtime := left(coalesce(p_report->>'runtime', ''), 40);
  v_channel := left(coalesce(p_report->>'channel', ''), 40);
  v_update := private.app_update_uuid(p_report->>'update_id');
  v_update_at := private.app_update_time(p_report->>'update_created_at');
  v_embedded := coalesce(p_report->>'embedded', '') = 'true';
  v_pending := private.app_update_uuid(p_report->>'pending_id');
  v_seen := private.app_update_uuid(p_report->>'seen_id');
  v_seen_at := private.app_update_time(p_report->>'seen_created_at');
  v_state := p_report->>'state';
  if v_state is null or v_state not in ('current', 'pending', 'downloading', 'failed') then v_state := 'current'; end if;
  v_error := nullif(left(coalesce(p_report->>'error', ''), 200), '');
  v_events := case when jsonb_typeof(p_report->'events') = 'array' then p_report->'events' else '[]'::jsonb end;

  -- Reports switched off by the owner: nothing is written, the phone is told so.
  if not coalesce((private.app_update_mode()->>'reports')::boolean, true) then
    return jsonb_build_object('latest_id', null, 'latest_created_at', null) || private.app_update_mode();
  end if;

  select d.user_id, d.last_seen_at into v_owner, v_last from private.app_update_devices d where d.device_id = p_device_id;
  -- The same phone again within seconds with nothing new to tell: answered without writing.
  if found and v_owner = v_user and v_last > now() - interval '20 seconds' and jsonb_array_length(v_events) = 0 then
    select l.update_id, l.created_at into v_latest from private.app_update_latest(v_platform, v_runtime, v_channel) l;
    return jsonb_build_object('latest_id', v_latest.update_id, 'latest_created_at', v_latest.created_at) || private.app_update_mode();
  end if;
  -- One account keeps at most ten phones; the one silent the longest makes room.
  if not found then
    delete from private.app_update_devices d
    where d.device_id in (
      select o.device_id from private.app_update_devices o
      where o.user_id = v_user order by o.last_seen_at desc offset 9);
  end if;

  for v_event in select e.value from jsonb_array_elements(v_events) with ordinality as e(value, n) where e.n <= 8 loop
    if (v_event->>'type') = 'activated' then
      v_activated_at := coalesce(private.app_update_time(v_event->>'at'), now());
    end if;
  end loop;

  insert into private.app_update_devices as d (
    device_id, user_id, platform, os_version, model, app_version, runtime_version, channel,
    update_id, update_created_at, embedded, emergency, pending_id, seen_id, state, blocked_by,
    last_check_at, failures, last_error, last_error_stage, last_error_at, last_activated_at)
  values (
    p_device_id, v_user, v_platform, left(p_report->>'os', 30), left(p_report->>'model', 80),
    left(coalesce(p_report->>'app_version', ''), 20), v_runtime, v_channel,
    v_update, v_update_at, v_embedded, coalesce(p_report->>'emergency', '') = 'true', v_pending, v_seen, v_state,
    left(p_report->>'blocked_by', 60), private.app_update_time(p_report->>'last_check_at'),
    coalesce(private.app_update_number(p_report->>'failures', 100000), 0)::integer,
    v_error, case when v_error is not null then left(p_report->>'error_stage', 20) end,
    case when v_error is not null then private.app_update_time(p_report->>'error_at') end, v_activated_at)
  on conflict (device_id) do update set
    user_id = excluded.user_id, platform = excluded.platform, os_version = excluded.os_version, model = excluded.model,
    app_version = excluded.app_version, runtime_version = excluded.runtime_version, channel = excluded.channel,
    update_id = excluded.update_id, update_created_at = excluded.update_created_at, embedded = excluded.embedded,
    emergency = excluded.emergency, pending_id = excluded.pending_id, seen_id = excluded.seen_id, state = excluded.state,
    blocked_by = excluded.blocked_by,
    -- The app forgets its last look when it restarts; the newest one known is kept.
    last_check_at = greatest(d.last_check_at, excluded.last_check_at),
    failures = excluded.failures,
    -- The last error stays readable after things work again; a new one replaces it.
    last_error = coalesce(excluded.last_error, d.last_error),
    last_error_stage = case when excluded.last_error is not null then excluded.last_error_stage else d.last_error_stage end,
    last_error_at = case when excluded.last_error is not null then excluded.last_error_at else d.last_error_at end,
    last_activated_at = coalesce(excluded.last_activated_at, d.last_activated_at),
    last_seen_at = now(), reports = d.reports + 1;

  -- What the update server told this phone: the update it runs (unless it is the one built into the app)
  -- and the newest one it was offered. Written down, and counted as real once an admin's phone says so
  -- or three different accounts do.
  v_admin := coalesce(private.is_admin(), false);
  for v_release, v_release_at in
    select x.id, x.at from (values
      (case when not v_embedded then v_update end, v_update_at),
      (v_seen, v_seen_at)) as x(id, at)
    where x.id is not null and x.at is not null and x.at <= now() + interval '10 minutes'
  loop
    select r.confirmed into v_known from private.app_update_releases r
    where r.platform = v_platform and r.runtime_version = v_runtime and r.channel = v_channel and r.update_id = v_release;
    if not found then
      -- One account cannot fill the list with updates nobody else has seen.
      if not v_admin and (select count(1) from private.app_update_releases r
          where r.reported_by = v_user and not r.confirmed and r.first_reported_at > now() - interval '1 day') >= 6 then
        continue;
      end if;
      insert into private.app_update_releases (platform, runtime_version, channel, update_id, created_at, reported_by, confirmed)
      values (v_platform, v_runtime, v_channel, v_release, v_release_at, v_user, v_admin) on conflict do nothing;
      v_known := v_admin;
    end if;
    if not v_known and (v_admin or (select count(distinct d.user_id) from private.app_update_devices d
        where d.platform = v_platform and d.runtime_version = v_runtime and d.channel = v_channel
          and (d.update_id = v_release or d.seen_id = v_release)) >= 3) then
      update private.app_update_releases r set confirmed = true
      where r.platform = v_platform and r.runtime_version = v_runtime and r.channel = v_channel and r.update_id = v_release;
    end if;
  end loop;

  -- One account's phones keep a bounded history, whatever they send.
  if (select count(1) from private.app_update_installs i join private.app_update_devices d on d.device_id = i.device_id
      where d.user_id = v_user) >= 300 then
    v_events := '[]'::jsonb;
  end if;

  for v_event in select e.value from jsonb_array_elements(v_events) with ordinality as e(value, n) where e.n <= 8 loop
    v_type := v_event->>'type';
    v_event_id := private.app_update_uuid(v_event->>'id');
    v_event_at := coalesce(private.app_update_time(v_event->>'at'), now());
    if v_event_id is null or v_type is null then continue; end if;
    if v_type = 'downloaded' then
      insert into private.app_update_installs as i (device_id, update_id, downloaded_at, download_ms)
      values (p_device_id, v_event_id, v_event_at, private.app_update_number(v_event->>'download_ms', 86400000)::integer)
      on conflict (device_id, update_id) do update set
        downloaded_at = coalesce(i.downloaded_at, excluded.downloaded_at), download_ms = coalesce(i.download_ms, excluded.download_ms);
    elsif v_type = 'activated' then
      insert into private.app_update_installs as i (device_id, update_id, downloaded_at, download_ms, activated_at, activated_via, waited_ms)
      values (p_device_id, v_event_id, null, private.app_update_number(v_event->>'download_ms', 86400000)::integer, v_event_at,
        left(v_event->>'via', 20), private.app_update_number(v_event->>'waited_ms', 31536000000))
      on conflict (device_id, update_id) do update set
        activated_at = coalesce(i.activated_at, excluded.activated_at), activated_via = coalesce(i.activated_via, excluded.activated_via),
        waited_ms = coalesce(i.waited_ms, excluded.waited_ms), download_ms = coalesce(i.download_ms, excluded.download_ms);
    elsif v_type in ('activation-failed', 'download-failed') then
      insert into private.app_update_installs as i (device_id, update_id, failed_at, failed_stage, failed_reason)
      values (p_device_id, v_event_id, v_event_at, case when v_type = 'activation-failed' then 'activate' else 'download' end, left(v_event->>'reason', 200))
      on conflict (device_id, update_id) do update set
        failed_at = excluded.failed_at, failed_stage = excluded.failed_stage, failed_reason = excluded.failed_reason;
    end if;
  end loop;

  -- Housekeeping, about once in a hundred reports: rows nobody will look at again.
  if random() < 0.01 then
    delete from private.app_update_installs i
    where coalesce(i.activated_at, i.failed_at, i.downloaded_at) < now() - interval '60 days';
    delete from private.app_update_devices d where d.last_seen_at < now() - interval '180 days';
    delete from private.app_update_releases r
    where r.first_reported_at < now() - interval '120 days'
      and not exists (select 1 from private.app_update_devices d where d.update_id = r.update_id or d.pending_id = r.update_id);
  end if;

  select l.update_id, l.created_at into v_latest from private.app_update_latest(v_platform, v_runtime, v_channel) l;
  return jsonb_build_object('latest_id', v_latest.update_id, 'latest_created_at', v_latest.created_at) || private.app_update_mode();
end;
$$;
revoke all on function public.report_app_update(uuid, jsonb) from public, anon;
grant execute on function public.report_app_update(uuid, jsonb) to authenticated;

-- Each phone seen in the period, with where it stands against the newest update for its kind.
--   latest       runs the newest update
--   pending      has downloaded the newest update and is waiting for a safe moment to start it
--   downloading  is downloading right now
--   failed       its last attempts to check or download failed
--   old          runs an older update (confirmed by the phone itself)
--   unknown      no update has been published for its app version yet
create or replace function private.app_update_standing(p_since timestamptz)
returns table (
  device_id uuid, user_id uuid, platform text, os_version text, model text, app_version text, runtime_version text,
  channel text, update_id uuid, update_created_at timestamptz, embedded boolean, emergency boolean, pending_id uuid,
  state text, blocked_by text, last_check_at timestamptz, failures integer, last_error text, last_error_stage text,
  last_error_at timestamptz, last_activated_at timestamptz, first_seen_at timestamptz, last_seen_at timestamptz,
  latest_id uuid, latest_created_at timestamptz, standing text)
language sql stable security definer set search_path = '' as $$
  select d.device_id, d.user_id, d.platform, d.os_version, d.model, d.app_version, d.runtime_version, d.channel,
    d.update_id, d.update_created_at, d.embedded, d.emergency, d.pending_id, d.state, d.blocked_by, d.last_check_at,
    d.failures, d.last_error, d.last_error_stage, d.last_error_at, d.last_activated_at, d.first_seen_at, d.last_seen_at,
    l.update_id, l.created_at,
    case when l.update_id is null then 'unknown'
      when d.update_id = l.update_id then 'latest'
      when d.pending_id = l.update_id then 'pending'
      when d.state = 'downloading' then 'downloading'
      when d.state = 'failed' then 'failed'
      else 'old' end
  from private.app_update_devices d
  left join lateral private.app_update_latest(d.platform, d.runtime_version, d.channel) l on true
  where p_since is null or d.last_seen_at >= p_since
$$;
revoke all on function private.app_update_standing(timestamptz) from public, anon, authenticated;

-- Accounts that used the installed app in the period and have no phone on record: their app has not said
-- anything yet (most likely it still runs a version from before these reports existed). They are counted
-- apart and never as "old". Read from the sign-in sessions; null when that cannot be read.
create or replace function private.app_update_silent_users(p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_result jsonb;
begin
  execute $q$
    select jsonb_build_object('users', count(1), 'android', count(1) filter (where x.android), 'ios', count(1) filter (where x.ios))
    from (
      select s.user_id, bool_or(s.user_agent ilike 'okhttp%') as android,
        bool_or(s.user_agent ilike '%cfnetwork%' or s.user_agent ilike '%darwin%') as ios
      from auth.sessions s
      where greatest(s.created_at, s.updated_at, s.refreshed_at at time zone 'utc') >= $1
        and (s.user_agent ilike 'okhttp%' or s.user_agent ilike '%cfnetwork%' or s.user_agent ilike '%darwin%')
        and not exists (select 1 from private.app_update_devices d where d.user_id = s.user_id)
      group by s.user_id) x
  $q$ into v_result using p_since;
  return v_result;
exception when others then
  return null;
end;
$$;
revoke all on function private.app_update_silent_users(timestamptz) from public, anon, authenticated;

create or replace function public.owner_app_update_stats(p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_days integer := least(greatest(coalesce(p_days, 7), 1), 90);
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 7), 1), 90));
begin
  if not private.is_app_owner(auth.uid()) then
    raise exception 'Owner only' using errcode = '42501';
  end if;
  return (
    with dev as (
      select s.device_id, s.user_id, s.platform, s.app_version, s.runtime_version, s.channel, s.standing, s.blocked_by,
        s.last_error, s.last_error_stage, s.last_error_at, s.latest_id, s.latest_created_at
      from private.app_update_standing(v_since) s
    ), per_user as (
      select d.user_id, bool_and(d.standing = 'latest') as all_latest, bool_or(d.standing = 'latest') as any_latest, count(1) as phones
      from dev d group by d.user_id
    ), latest as (
      select distinct d.platform, d.runtime_version, d.channel, d.latest_id, d.latest_created_at
      from dev d where d.latest_id is not null
    ), inst as (
      -- What happened to the newest updates on the phones that tried them.
      select i.device_id, i.update_id, i.activated_at, i.failed_at, i.failed_stage, i.failed_reason, i.download_ms, i.waited_ms,
        l.latest_created_at as published_at
      from private.app_update_installs i
      join (select distinct t.latest_id, t.latest_created_at from latest t) l on l.latest_id = i.update_id
    ), took as (
      select extract(epoch from (i.activated_at - i.published_at)) / 60.0 as minutes
      from inst i where i.activated_at is not null and i.activated_at > i.published_at
    ), reasons as (
      select coalesce(d.last_error_stage, 'check') as stage, left(d.last_error, 90) as reason, count(1) as phones
      from dev d where d.last_error is not null and d.last_error_at >= v_since
      group by 1, 2
      union all
      select 'activate', left(coalesce(i.failed_reason, 'unknown'), 90), count(1)
      from inst i where i.failed_stage = 'activate' and i.activated_at is null
      group by 2
    )
    select jsonb_build_object(
      'days', v_days,
      'generated_at', now(),
      'settings', (select jsonb_build_object('mode', s.mode, 'reports', s.reports, 'updated_at', s.updated_at) from private.app_update_settings s where s.id),
      'devices', (select count(1) from dev),
      'users', (select count(1) from per_user),
      'users_all_latest', (select count(1) from per_user u where u.all_latest),
      'users_several_phones', (select count(1) from per_user u where u.phones > 1),
      'standing', (select coalesce(jsonb_object_agg(x.standing, x.phones), '{}'::jsonb)
        from (select d.standing, count(1) as phones from dev d group by d.standing) x),
      'silent', private.app_update_silent_users(v_since),
      'latest', (select coalesce(jsonb_agg(jsonb_build_object(
          'platform', l.platform, 'runtime', l.runtime_version, 'channel', l.channel,
          'update_id', l.latest_id, 'created_at', l.latest_created_at,
          'phones', (select count(1) from dev d where d.platform = l.platform and d.runtime_version = l.runtime_version and d.channel = l.channel),
          'on_latest', (select count(1) from dev d where d.platform = l.platform and d.runtime_version = l.runtime_version and d.channel = l.channel and d.standing = 'latest'))
          order by l.platform, l.runtime_version desc, l.channel), '[]'::jsonb) from latest l),
      'by_platform', (select coalesce(jsonb_agg(jsonb_build_object('platform', x.platform, 'phones', x.phones, 'latest', x.latest,
          'pending', x.pending, 'failed', x.failed, 'old', x.old) order by x.platform), '[]'::jsonb)
        from (select d.platform, count(1) as phones, count(1) filter (where d.standing = 'latest') as latest,
            count(1) filter (where d.standing = 'pending') as pending, count(1) filter (where d.standing = 'failed') as failed,
            count(1) filter (where d.standing = 'old') as old
          from dev d group by d.platform) x),
      'by_version', (select coalesce(jsonb_agg(jsonb_build_object('app_version', x.app_version, 'runtime', x.runtime_version,
          'phones', x.phones, 'latest', x.latest) order by x.phones desc, x.app_version desc), '[]'::jsonb)
        from (select d.app_version, d.runtime_version, count(1) as phones, count(1) filter (where d.standing = 'latest') as latest
          from dev d group by d.app_version, d.runtime_version) x),
      'installs', (select jsonb_build_object(
          'activated', count(1) filter (where i.activated_at is not null),
          'failed', count(1) filter (where i.activated_at is null and i.failed_at is not null),
          'download_seconds', round((avg(i.download_ms) filter (where i.download_ms > 0) / 1000.0)::numeric, 1),
          'wait_minutes', round((avg(i.waited_ms) filter (where i.activated_at is not null and i.waited_ms >= 0) / 60000.0)::numeric, 1))
        from inst i),
      'publish_to_active', (select jsonb_build_object(
          'phones', count(1),
          'average_minutes', round(avg(t.minutes)::numeric, 1),
          'median_minutes', round((percentile_cont(0.5) within group (order by t.minutes))::numeric, 1))
        from took t),
      'failure_reasons', (select coalesce(jsonb_agg(jsonb_build_object('stage', x.stage, 'reason', x.reason, 'phones', x.phones)
          order by x.phones desc, x.reason), '[]'::jsonb)
        from (select r.stage, r.reason, sum(r.phones) as phones from reasons r group by r.stage, r.reason order by 3 desc, 2 limit 8) x),
      'waiting_for', (select coalesce(jsonb_agg(jsonb_build_object('reason', x.reason, 'phones', x.phones) order by x.phones desc, x.reason), '[]'::jsonb)
        from (select coalesce(split_part(d.blocked_by, ':', 1), 'not-yet') as reason, count(1) as phones
          from dev d where d.standing = 'pending' group by 1 order by 2 desc limit 6) x)
    )
  );
end;
$$;
revoke all on function public.owner_app_update_stats(integer) from public, anon;
grant execute on function public.owner_app_update_stats(integer) to authenticated;

-- Finds accounts by name, phone or email and shows each one's phones and where they stand.
create or replace function public.owner_app_update_search(p_query text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
  v_pattern text;
  v_digits text;
begin
  if not private.is_app_owner(auth.uid()) then
    raise exception 'Owner only' using errcode = '42501';
  end if;
  if length(v_query) < 2 then
    return '[]'::jsonb;
  end if;
  v_pattern := '%' || replace(replace(replace(lower(v_query), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_digits := regexp_replace(translate(v_query, '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\D', '', 'g');
  v_digits := regexp_replace(v_digits, '^(00963|963|0)', '');
  return (
    with hits as (
      select u.id, coalesce(nullif(btrim(p.display_name), ''), '') as name, u.phone::text as phone, u.email::text as email,
        u.last_sign_in_at,
        (select max(d.last_seen_at) from private.app_update_devices d where d.user_id = u.id) as last_report
      from auth.users u
      left join public.profiles p on p.id = u.id
      where lower(coalesce(p.display_name, '')) like v_pattern
        or lower(coalesce(u.email::text, '')) like v_pattern
        or (length(v_digits) >= 4 and coalesce(u.phone::text, '') like '%' || v_digits || '%')
      order by 6 desc nulls last, u.last_sign_in_at desc nulls last, u.id
      limit 20
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', h.id, 'name', h.name, 'phone', h.phone, 'email', h.email, 'last_sign_in_at', h.last_sign_in_at,
      'roles', (select coalesce(jsonb_agg(r.role::text order by r.role::text), '[]'::jsonb) from public.user_roles r where r.user_id = h.id),
      'phones', (select coalesce(jsonb_agg(jsonb_build_object(
          'device', left(s.device_id::text, 8), 'platform', s.platform, 'os', s.os_version, 'model', s.model,
          'app_version', s.app_version, 'runtime', s.runtime_version, 'channel', s.channel,
          'update_id', s.update_id, 'update_created_at', s.update_created_at, 'embedded', s.embedded, 'emergency', s.emergency,
          'pending_id', s.pending_id, 'standing', s.standing, 'state', s.state, 'blocked_by', s.blocked_by,
          'latest_id', s.latest_id, 'latest_created_at', s.latest_created_at,
          'last_check_at', s.last_check_at, 'last_activated_at', s.last_activated_at,
          'failures', s.failures, 'last_error', s.last_error, 'last_error_stage', s.last_error_stage, 'last_error_at', s.last_error_at,
          'first_seen_at', s.first_seen_at, 'last_seen_at', s.last_seen_at) order by s.last_seen_at desc), '[]'::jsonb)
        from private.app_update_standing(null) s where s.user_id = h.id)
    ) order by h.last_report desc nulls last, h.last_sign_in_at desc nulls last, h.id), '[]'::jsonb)
    from hits h
  );
end;
$$;
revoke all on function public.owner_app_update_search(text) from public, anon;
grant execute on function public.owner_app_update_search(text) to authenticated;
