-- 1. Browser push only for people who have a browser subscription.
--    Every new notification used to call the push-notification function, which then found that the
--    recipient has no browser subscription and answered "0 delivered". Phones are served by the other
--    trigger (Expo push), which already checks for a device first. Now this one checks too.
create or replace function private.dispatch_web_push_for_notification()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_dispatch_secret text;
begin
  if not exists (select 1 from public.web_push_subscriptions s where s.user_id = new.recipient_id) then
    return new;
  end if;

  select decrypted_secret into v_dispatch_secret
  from vault.decrypted_secrets
  where name = 'labbayk_push_dispatch_secret';
  if v_dispatch_secret is null then return new; end if;

  perform net.http_post(
    url := 'https://ikldhwnwhbotujfyfpzy.supabase.co/functions/v1/push-notification',
    body := jsonb_build_object('notification_id', new.id),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-labbayk-push-secret', v_dispatch_secret
    ),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  raise warning 'Web push dispatch failed for notification %: %', new.id, sqlerrm;
  return new;
end;
$$;
revoke all on function private.dispatch_web_push_for_notification() from public, anon, authenticated;

-- 2. The administrator's list reads orders by date (newest finished ones first). Without an index on the
--    date the database reads the whole table for it.
create index if not exists orders_created_idx on public.orders (created_at desc);
