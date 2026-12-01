-- In-app "suggestion or report a problem" feedback.
-- Additive only: one new table and two RPCs. No existing table, policy, pricing or order logic changes.
-- Writes go through public.submit_app_feedback (RPC only, rate limited, idempotent on retry);
-- only administrators can read the feedback. Rows are removed with the user's account (on delete cascade).

create table public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_key uuid not null,
  category text not null check (category in ('suggestion', 'problem')),
  message text not null check (char_length(message) between 10 and 1000),
  user_role text not null check (user_role in ('customer', 'driver', 'admin')),
  app_version text check (app_version is null or char_length(app_version) <= 40),
  platform text check (platform is null or platform in ('android', 'ios', 'web')),
  created_at timestamptz not null default now(),
  unique (user_id, client_key)
);
create index app_feedback_created_at_idx on public.app_feedback(created_at desc);

alter table public.app_feedback enable row level security;
create policy app_feedback_admin_read on public.app_feedback for select to authenticated using (private.is_admin());
revoke all on public.app_feedback from public, anon, authenticated;
grant select on public.app_feedback to authenticated;

create or replace function private.submit_app_feedback(p_client_key uuid, p_category text, p_message text, p_app_version text, p_platform text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_message text := trim(coalesce(p_message, ''));
  v_id uuid;
  v_role text;
begin
  if v_user is null then raise exception 'Sign in required'; end if;
  if p_client_key is null then raise exception 'Client key is required'; end if;
  if p_category not in ('suggestion', 'problem') then raise exception 'Unknown feedback category'; end if;
  if char_length(v_message) not between 10 and 1000 then raise exception 'Feedback must be 10 to 1000 characters'; end if;
  -- A retry after a dropped connection returns the row that already arrived instead of creating a duplicate.
  select id into v_id from public.app_feedback where user_id = v_user and client_key = p_client_key;
  if v_id is not null then return v_id; end if;
  if (select count(*) from public.app_feedback where user_id = v_user and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Feedback rate limit reached';
  end if;
  v_role := case
    when private.is_admin() then 'admin'
    when exists (select 1 from public.driver_profiles where user_id = v_user and review_status = 'approved') then 'driver'
    else 'customer' end;
  insert into public.app_feedback(user_id, client_key, category, message, user_role, app_version, platform)
    values (v_user, p_client_key, p_category, v_message, v_role,
      nullif(left(trim(coalesce(p_app_version, '')), 40), ''),
      case when p_platform in ('android', 'ios', 'web') then p_platform end)
    on conflict (user_id, client_key) do nothing
    returning id into v_id;
  if v_id is null then
    select id into v_id from public.app_feedback where user_id = v_user and client_key = p_client_key;
  end if;
  return v_id;
end;
$$;
revoke all on function private.submit_app_feedback(uuid, text, text, text, text) from public, anon;
grant execute on function private.submit_app_feedback(uuid, text, text, text, text) to authenticated;

create or replace function public.submit_app_feedback(p_client_key uuid, p_category text, p_message text, p_app_version text default null, p_platform text default null)
returns uuid language sql security invoker set search_path = '' as $$
  select private.submit_app_feedback($1, $2, $3, $4, $5);
$$;
revoke all on function public.submit_app_feedback(uuid, text, text, text, text) from public, anon;
grant execute on function public.submit_app_feedback(uuid, text, text, text, text) to authenticated;
