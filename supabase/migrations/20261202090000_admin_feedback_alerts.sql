-- Alert administrators when a user sends feedback from «اقتراح أو الإبلاغ عن مشكلة».
-- Requires 20261201063038_app_feedback.sql.
--
-- One notification row per super_admin is inserted when feedback arrives. The existing
-- notification triggers (Expo push and web push) then deliver it like every other alert.
-- Changes to an existing table: public.notifications gets one nullable column (source_feedback_id)
-- and its source check also accepts feedback alerts. Existing rows and other alert types are unchanged.

alter table public.notifications
  add column source_feedback_id uuid references public.app_feedback(id) on delete cascade;

alter table public.notifications drop constraint notifications_source_or_announcement_check;
alter table public.notifications
  add constraint notifications_source_or_announcement_check
  check (
    (
      source_feedback_id is null
      and (
        ((source_event_id is null) <> (source_offer_id is null))
        or (source_event_id is null and source_offer_id is null and order_id is null and event_type = 'app_announcement')
      )
    )
    or (
      source_feedback_id is not null
      and source_event_id is null
      and source_offer_id is null
      and order_id is null
      and event_type = 'app_feedback'
    )
  );

create unique index notifications_feedback_recipient_unique
  on public.notifications(recipient_id, source_feedback_id) where source_feedback_id is not null;
create index notifications_source_feedback_id_idx
  on public.notifications(source_feedback_id) where source_feedback_id is not null;

create or replace function private.notify_admins_of_app_feedback()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_title text := case new.category when 'problem' then 'مشكلة جديدة من مستخدم' else 'اقتراح جديد من مستخدم' end;
  v_who text := case new.user_role when 'driver' then 'سائق' when 'admin' then 'إدارة' else 'زبون' end;
  v_excerpt text := regexp_replace(new.message, '\s+', ' ', 'g');
begin
  if char_length(v_excerpt) > 140 then v_excerpt := left(v_excerpt, 140) || '…'; end if;
  insert into public.notifications(recipient_id, source_feedback_id, event_type, title, body)
    select ur.user_id, new.id, 'app_feedback', v_title, v_who || ': ' || v_excerpt
    from public.user_roles ur
    where ur.role = 'super_admin' and ur.user_id is distinct from new.user_id
    on conflict (recipient_id, source_feedback_id) where source_feedback_id is not null do nothing;
  return new;
exception when others then
  -- An alert problem must never block the feedback itself from being saved.
  raise warning 'Feedback alert failed for %: %', new.id, sqlerrm;
  return new;
end;
$$;
revoke all on function private.notify_admins_of_app_feedback() from public, anon, authenticated;
create trigger app_feedback_admin_alert after insert on public.app_feedback
  for each row execute function private.notify_admins_of_app_feedback();

-- Marks the caller's unread feedback alerts as read (when an admin opens the feedback list). Returns how many.
create or replace function private.mark_app_feedback_alerts_read()
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.notifications set read_at = now()
    where recipient_id = auth.uid() and event_type = 'app_feedback' and read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.mark_app_feedback_alerts_read() from public, anon;
grant execute on function private.mark_app_feedback_alerts_read() to authenticated;

create or replace function public.mark_app_feedback_alerts_read()
returns integer language sql security invoker set search_path = '' as $$
  select private.mark_app_feedback_alerts_read();
$$;
revoke all on function public.mark_app_feedback_alerts_read() from public, anon;
grant execute on function public.mark_app_feedback_alerts_read() to authenticated;
