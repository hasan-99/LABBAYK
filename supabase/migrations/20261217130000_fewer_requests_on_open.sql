-- Fewer requests when the app is opened. Two read-only functions that answer in one call what the app used to
-- ask in several. They run with the caller's own rights, so the access rules of every table still apply: each
-- one returns only what that signed-in user could already read by asking the tables directly.
-- Nothing is written, deleted or changed by this file or by these functions.

-- 1. Who is this user: roles, driver application status, name, unread notification count and the unread
--    announcement with the given title (if any). Replaces five separate reads at start-up.
create or replace function public.app_boot(p_announcement_title text default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $function$
  select jsonb_build_object(
    'roles', coalesce((select jsonb_agg(ur.role) from public.user_roles ur where ur.user_id = (select auth.uid())), '[]'::jsonb),
    'review_status', (select dp.review_status from public.driver_profiles dp where dp.user_id = (select auth.uid())),
    'display_name', (select p.display_name from public.profiles p where p.id = (select auth.uid())),
    'unread_notifications', (select count(*) from public.notifications n where n.recipient_id = (select auth.uid()) and n.read_at is null),
    'announcement', (
      select jsonb_build_object('id', n.id, 'title', n.title, 'body', n.body)
      from public.notifications n
      where p_announcement_title is not null and n.recipient_id = (select auth.uid())
        and n.event_type = 'app_announcement' and n.title = p_announcement_title and n.read_at is null
      order by n.created_at desc
      limit 1
    )
  );
$function$;

revoke all on function public.app_boot(text) from public, anon;
grant execute on function public.app_boot(text) to authenticated;

-- 2. The customer's offers: loyalty points, the loyalty switch and the welcome offer. Replaces three reads.
create or replace function public.customer_offers_state()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $function$
  select jsonb_build_object(
    'account', (
      select jsonb_build_object('points_balance', a.points_balance, 'lifetime_points_earned', a.lifetime_points_earned)
      from public.customer_loyalty_accounts a where a.customer_id = (select auth.uid())
    ),
    'loyalty_enabled', (select o.loyalty_enabled from public.app_offers o where o.id = 1),
    'welcome', (select to_jsonb(w) from public.get_welcome_offer() w limit 1)
  );
$function$;

revoke all on function public.customer_offers_state() from public, anon;
grant execute on function public.customer_offers_state() to authenticated;

-- The app's API layer learns about the new functions at once.
notify pgrst, 'reload schema';
