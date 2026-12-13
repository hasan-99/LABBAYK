-- The sign-in screen has «احكينا عالواتساب» for people who cannot sign up or do not get the code.
-- They are not signed in yet, so they read the support numbers as anon. Only the two public contact
-- numbers become readable (same policy as for signed-in users); nothing else in app_settings.
-- Without this migration the app falls back to the support number built into the app.
drop policy if exists app_settings_read_support_anon on public.app_settings;
create policy app_settings_read_support_anon on public.app_settings
  for select to anon using (key in ('support_phone', 'support_whatsapp'));
grant select on public.app_settings to anon;
