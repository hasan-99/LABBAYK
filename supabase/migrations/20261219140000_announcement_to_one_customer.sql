-- «إشعار للزباين»: a third choice, «زبون واحد». The administrator searches for a customer by name,
-- phone or email, picks one, and the notification is written for that account alone. Only that
-- account can read its row (notifications_select_own), and the push goes only to the phones
-- signed in to that account (private.dispatch_expo_push_for_notification).

begin;

-- The record of what was sent also keeps who a single notification went to.
alter table public.announcements add column if not exists recipient_id uuid references auth.users(id) on delete set null;
alter table public.announcements add column if not exists recipient_label text;

do $$
declare
  v_name text;
begin
  for v_name in
    select c.conname from pg_catalog.pg_constraint c
    where c.conrelid = 'public.announcements'::regclass and c.contype = 'c'
      and pg_catalog.pg_get_constraintdef(c.oid) ilike '%audience%'
  loop
    execute format('alter table public.announcements drop constraint %I', v_name);
  end loop;
end;
$$;
alter table public.announcements add constraint announcements_audience_check
  check (audience in ('customers', 'everyone', 'one'));
alter table public.announcements drop constraint if exists announcements_one_has_recipient;
alter table public.announcements add constraint announcements_one_has_recipient
  check (audience <> 'one' or recipient_label is not null);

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
           'recipients', a.recipients, 'recipient', a.recipient_label, 'sent_at', a.sent_at) order by a.sent_at desc, a.id desc), '[]'::jsonb)
    into v_recent
    from (select * from public.announcements order by sent_at desc, id desc limit 5) a;
  -- "single" tells the app that sending to one customer is available on this database.
  return jsonb_build_object('customers', v_customers, 'everyone', v_everyone, 'recent', v_recent, 'now', now(), 'single', true);
end;
$$;
revoke all on function public.admin_announcement_overview() from public, anon;
grant execute on function public.admin_announcement_overview() to authenticated;

-- Same as before, except that a notification sent to one customer does not count as "already sent"
-- for everybody (an administrator may try the text on one account first).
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
    where a.title = v_title and a.body = v_body and a.audience <> 'one'
      and a.sent_at > now() - interval '10 minutes') then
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

-- Search among customer accounts (no role other than "customer") by part of the name, the phone or the email.
create or replace function public.admin_find_announcement_customers(p_query text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query text := lower(btrim(translate(coalesce(p_query, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')));
  v_digits text;
  v_people jsonb;
  v_total integer;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if char_length(v_query) < 2 then return jsonb_build_object('people', '[]'::jsonb, 'more', false); end if;
  if char_length(v_query) > 80 then v_query := left(v_query, 80); end if;

  -- A number is compared without the country code or the leading zero, so 0944…, 944… and +963944… all match.
  v_digits := regexp_replace(v_query, '[^0-9]', '', 'g');
  if v_query ~ '^[0-9+ ()-]+$' then
    v_digits := regexp_replace(v_digits, '^(00963|963|0)', '');
  else
    v_digits := '';
  end if;

  with matched as (
    select u.id, btrim(coalesce(p.display_name, '')) as name,
           coalesce(u.phone, '') as phone, coalesce(u.email, '') as email
    from auth.users u
    left join public.profiles p on p.id = u.id
    where not exists (select 1 from public.user_roles r
                      where r.user_id = u.id and r.role <> 'customer'::public.app_role)
      and (
        position(v_query in lower(coalesce(p.display_name, ''))) > 0
        or position(v_query in lower(coalesce(u.email, ''))) > 0
        or (char_length(v_digits) >= 2
            and position(v_digits in regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g')) > 0)
      )
  ), listed as (
    select * from matched order by (name = ''), lower(name), id limit 12
  )
  select coalesce((select jsonb_agg(jsonb_build_object('user_id', l.id, 'name', l.name, 'phone', l.phone, 'email', l.email)
                            order by (l.name = ''), lower(l.name), l.id) from listed l), '[]'::jsonb),
         (select count(*) from matched)
    into v_people, v_total;
  return jsonb_build_object('people', v_people, 'more', v_total > 12);
end;
$$;
revoke all on function public.admin_find_announcement_customers(text) from public, anon;
grant execute on function public.admin_find_announcement_customers(text) to authenticated;

-- One notification row, for the chosen customer account only.
create or replace function public.admin_send_announcement_to_customer(p_title text, p_body text, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_label text;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if char_length(v_title) not between 2 and 60 then raise exception 'Announcement title must be 2 to 60 characters'; end if;
  if char_length(v_body) not between 2 and 200 then raise exception 'Announcement text must be 2 to 200 characters'; end if;
  if p_user_id is null then raise exception 'Announcement recipient not found'; end if;

  select coalesce(nullif(btrim(coalesce(p.display_name, '')), ''), nullif(u.phone, ''), nullif(u.email, ''), 'زبون')
    into v_label
    from auth.users u
    left join public.profiles p on p.id = u.id
    where u.id = p_user_id;
  if not found then raise exception 'Announcement recipient not found'; end if;
  if exists (select 1 from public.user_roles r
             where r.user_id = p_user_id and r.role <> 'customer'::public.app_role) then
    raise exception 'Announcement recipient is not a customer account';
  end if;

  perform pg_advisory_xact_lock(hashtext('labbayk:announcement'));
  if exists (select 1 from public.announcements a
    where a.audience = 'one' and a.recipient_id = p_user_id and a.title = v_title and a.body = v_body
      and a.sent_at > now() - interval '10 minutes') then
    raise exception 'Announcement already sent';
  end if;

  insert into public.notifications (recipient_id, event_type, title, body)
  values (p_user_id, 'app_announcement', v_title, v_body);

  insert into public.announcements (title, body, audience, recipients, sent_by, recipient_id, recipient_label)
  values (v_title, v_body, 'one', 1, auth.uid(), p_user_id, left(v_label, 120));
  return jsonb_build_object('recipients', 1);
end;
$$;
revoke all on function public.admin_send_announcement_to_customer(text, text, uuid) from public, anon;
grant execute on function public.admin_send_announcement_to_customer(text, text, uuid) to authenticated;

commit;

notify pgrst, 'reload schema';
