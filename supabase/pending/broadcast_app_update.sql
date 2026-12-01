-- Run in the LABBAYK Supabase SQL Editor only after this version is available
-- on Google Play to its intended audience. Update the version and message below
-- for every release. Keep the title exact: the app matches it to show the Store CTA.
do $$
declare
  v_version text := '1.0.4';
  v_message text := 'صار تحديث لبّيك الجديد متاحاً على Google Play. افتح التطبيق واضغط «تحديث التطبيق الآن» لتنزيله.';
  v_google_play_available boolean := false; -- Change to true only after the release is available to its audience.
  v_title constant text := 'تحديث جديد في تطبيق لبّيك';
  v_body text;
  v_inserted integer;
begin
  if not v_google_play_available then
    raise exception 'Set v_google_play_available to true only after Google Play makes this release available.';
  end if;

  perform pg_advisory_xact_lock(hashtext('labbayk:app-update-announcement'));
  v_body := 'الإصدار ' || v_version || ': ' || v_message;

  insert into public.notifications (recipient_id, event_type, title, body)
  select users.id, 'app_announcement', v_title, v_body
  from auth.users as users
  where not exists (
    select 1
    from public.notifications as existing
    where existing.recipient_id = users.id
      and existing.event_type = 'app_announcement'
      and existing.title = v_title
      and existing.body = v_body
  );

  get diagnostics v_inserted = row_count;
  raise notice 'App update announcement created for % users.', v_inserted;
end;
$$;
