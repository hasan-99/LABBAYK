-- «إشعار للزباين»: an administrator writes a title and a text in the app; every customer (or every
-- user) gets it as a notification. The row added to public.notifications is what shows in the app's
-- list, and the existing push triggers on that table send it to the phones.

-- What was sent, when, and to how many: shown to administrators, and used to stop a double send.
create table if not exists public.announcements (
  id bigint generated always as identity primary key,
  title text not null check (char_length(title) between 2 and 60),
  body text not null check (char_length(body) between 2 and 200),
  audience text not null check (audience in ('customers', 'everyone')),
  recipients integer not null check (recipients >= 0),
  sent_at timestamptz not null default now(),
  sent_by uuid
);
create index if not exists announcements_sent_at_idx on public.announcements (sent_at desc);
alter table public.announcements enable row level security;
revoke all on public.announcements from public, anon, authenticated;

-- A customer here is an account with no role other than "customer" (drivers and administrators are left out).
create or replace function public.admin_announcement_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_customers integer;
  v_everyone integer;
  v_recent jsonb;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  select count(*) filter (where not exists (
           select 1 from public.user_roles r
           where r.user_id = u.id and r.role <> 'customer'::public.app_role)),
         count(*)
    into v_customers, v_everyone
    from auth.users u;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'body', a.body, 'audience', a.audience,
           'recipients', a.recipients, 'sent_at', a.sent_at) order by a.sent_at desc, a.id desc), '[]'::jsonb)
    into v_recent
    from (select * from public.announcements order by sent_at desc, id desc limit 5) a;
  return jsonb_build_object('customers', v_customers, 'everyone', v_everyone, 'recent', v_recent, 'now', now());
end;
$$;
revoke all on function public.admin_announcement_overview() from public, anon;
grant execute on function public.admin_announcement_overview() to authenticated;

create or replace function public.admin_send_announcement(p_title text, p_body text, p_audience text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_count integer;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if char_length(v_title) not between 2 and 60 then raise exception 'Announcement title must be 2 to 60 characters'; end if;
  if char_length(v_body) not between 2 and 200 then raise exception 'Announcement text must be 2 to 200 characters'; end if;
  if p_audience is null or p_audience not in ('customers', 'everyone') then raise exception 'Unknown announcement audience'; end if;

  -- One send at a time, and the same text is not sent twice within ten minutes (a double press).
  perform pg_advisory_xact_lock(hashtext('labbayk:announcement'));
  if exists (select 1 from public.announcements a
    where a.title = v_title and a.body = v_body and a.sent_at > now() - interval '10 minutes') then
    raise exception 'Announcement already sent';
  end if;

  insert into public.notifications (recipient_id, event_type, title, body)
  select u.id, 'app_announcement', v_title, v_body
  from auth.users u
  where p_audience = 'everyone'
     or not exists (select 1 from public.user_roles r
                    where r.user_id = u.id and r.role <> 'customer'::public.app_role);
  get diagnostics v_count = row_count;

  insert into public.announcements (title, body, audience, recipients, sent_by)
  values (v_title, v_body, p_audience, v_count, auth.uid());
  return jsonb_build_object('recipients', v_count);
end;
$$;
revoke all on function public.admin_send_announcement(text, text, text) from public, anon;
grant execute on function public.admin_send_announcement(text, text, text) to authenticated;
