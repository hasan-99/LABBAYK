-- «جبلي من الشام · قريباً»: a customer says whether they like a service that is still coming.
-- One vote per account and feature. Voting again replaces the earlier vote, so the last one is what counts.
-- Nothing is sent to anyone; only the app owner reads the two totals.

create table if not exists public.feature_votes (
  user_id uuid not null references auth.users(id) on delete cascade,
  feature text not null,
  liked boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, feature)
);

alter table public.feature_votes enable row level security;
revoke all on public.feature_votes from public, anon, authenticated;

create or replace function public.vote_on_feature(p_feature text, p_liked boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Sign in required';
  end if;
  -- Only features the app really shows, so nobody can fill the table with made-up names.
  if p_liked is null or p_feature is null or p_feature not in ('sham_trip') then
    raise exception 'Invalid vote';
  end if;
  insert into public.feature_votes(user_id, feature, liked)
  values (v_user, p_feature, p_liked)
  on conflict (user_id, feature) do update set liked = excluded.liked, updated_at = now();
  return p_liked;
end
$$;

-- The caller's own vote: true, false, or null when they have not voted.
create or replace function public.my_feature_vote(p_feature text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select v.liked from public.feature_votes v
  where v.user_id = (select auth.uid()) and v.feature = p_feature
$$;

create or replace function public.owner_feature_votes(p_feature text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_app_owner((select auth.uid())) then
    raise insufficient_privilege using message = 'Owner access required';
  end if;
  return (
    select jsonb_build_object(
      'liked', count(*) filter (where v.liked),
      'disliked', count(*) filter (where not v.liked))
    from public.feature_votes v where v.feature = p_feature);
end
$$;

revoke all on function public.vote_on_feature(text, boolean) from public, anon;
revoke all on function public.my_feature_vote(text) from public, anon;
revoke all on function public.owner_feature_votes(text) from public, anon;
grant execute on function public.vote_on_feature(text, boolean) to authenticated;
grant execute on function public.my_feature_vote(text) to authenticated;
grant execute on function public.owner_feature_votes(text) to authenticated;
