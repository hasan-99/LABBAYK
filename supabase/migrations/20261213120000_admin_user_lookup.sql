-- Admin user lookups that read only what the screen needs.
--
-- admin_list_users returns the newest 500 accounts in one response. The admin screens only used it to
-- turn ids into names, and the web users page filtered it in the browser, so older accounts showed
-- as '#abc123' and could not be found by search. These functions replace those uses:
--   admin_user_names(ids)   names (display name or email) for the given ids only, 500 ids per call
--   admin_search_users(...)  the users page, searched and paged on the server
--   admin_user_counts()     the users page headline numbers
-- Same pattern as admin_list_users: the check runs in a private security definer function and the
-- public function is a thin security invoker wrapper. admin_list_users itself is left unchanged.

begin;

create or replace function private.admin_user_names_impl(p_ids uuid[])
returns table (user_id uuid, name text, display_name text, email text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_ids), 0) > 500 then
    raise exception 'Too many ids (500 at most)' using errcode = '22023';
  end if;

  return query
  select
    u.id,
    coalesce(nullif(btrim(p.display_name), ''), u.email::text, ''),
    coalesce(p.display_name, ''),
    coalesce(u.email::text, '')
  from auth.users as u
  left join public.profiles as p on p.id = u.id
  where u.id = any(coalesce(p_ids, array[]::uuid[]));
end;
$$;

revoke all on function private.admin_user_names_impl(uuid[]) from public, anon, authenticated;
grant execute on function private.admin_user_names_impl(uuid[]) to authenticated;

create or replace function public.admin_user_names(p_ids uuid[])
returns table (user_id uuid, name text, display_name text, email text)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.admin_user_names_impl(p_ids);
$$;

revoke all on function public.admin_user_names(uuid[]) from public, anon, authenticated;
grant execute on function public.admin_user_names(uuid[]) to authenticated;

comment on function public.admin_user_names(uuid[]) is
  'Display name (or email) for the given account ids. Super admins only, 500 ids per call.';

-- Newest first, keyset paged on (created_at, id): pass the last row's created_at and user_id to get
-- the next page. p_query matches email, display name, id or role (case-insensitive substring).
create or replace function private.admin_search_users_impl(
  p_query text default null,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 50
)
returns table (
  user_id uuid,
  email text,
  email_confirmed boolean,
  account_suspended boolean,
  display_name text,
  roles text[],
  driver_status public.driver_review_status,
  created_at timestamptz,
  last_sign_in_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query text := nullif(btrim(coalesce(p_query, '')), '');
  v_pattern text;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  if not private.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if v_query is not null then
    v_pattern := '%' || replace(replace(replace(lower(v_query), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  select
    u.id,
    u.email::text,
    u.email_confirmed_at is not null,
    coalesce(u.banned_until > now(), false),
    coalesce(p.display_name, ''),
    coalesce(array_agg(ur.role::text order by ur.role::text)
      filter (where ur.role is not null), array[]::text[]),
    dp.review_status,
    u.created_at,
    u.last_sign_in_at
  from auth.users as u
  left join public.profiles as p on p.id = u.id
  left join public.user_roles as ur on ur.user_id = u.id
  left join public.driver_profiles as dp on dp.user_id = u.id
  where (p_before_created_at is null
      or u.created_at < p_before_created_at
      or (u.created_at = p_before_created_at and p_before_id is not null and u.id < p_before_id))
    and (v_pattern is null
      or lower(coalesce(u.email::text, '')) like v_pattern
      or lower(coalesce(p.display_name, '')) like v_pattern
      or u.id::text like v_pattern
      or exists (
        select 1 from public.user_roles as r
        where r.user_id = u.id and r.role::text like v_pattern
      ))
  group by u.id, u.email, u.email_confirmed_at, u.banned_until, p.display_name,
    dp.review_status, u.created_at, u.last_sign_in_at
  order by u.created_at desc, u.id desc
  limit v_limit;
end;
$$;

revoke all on function private.admin_search_users_impl(text, timestamptz, uuid, integer) from public, anon, authenticated;
grant execute on function private.admin_search_users_impl(text, timestamptz, uuid, integer) to authenticated;

create or replace function public.admin_search_users(
  p_query text default null,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 50
)
returns table (
  user_id uuid,
  email text,
  email_confirmed boolean,
  account_suspended boolean,
  display_name text,
  roles text[],
  driver_status public.driver_review_status,
  created_at timestamptz,
  last_sign_in_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.admin_search_users_impl(p_query, p_before_created_at, p_before_id, p_limit);
$$;

revoke all on function public.admin_search_users(text, timestamptz, uuid, integer) from public, anon, authenticated;
grant execute on function public.admin_search_users(text, timestamptz, uuid, integer) to authenticated;

comment on function public.admin_search_users(text, timestamptz, uuid, integer) is
  'User directory for super admins: searched on the server and keyset paged by (created_at, id), 200 rows per page at most.';

-- Headline numbers for the users page, counted on the server now that the page loads 50 rows at a time.
create or replace function private.admin_user_counts_impl()
returns table (total_users bigint, pending_drivers bigint, suspended_users bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  return query
  select
    (select count(*) from auth.users),
    (select count(*) from public.driver_profiles as dp where dp.review_status = 'pending'),
    (select count(*) from auth.users as u where u.banned_until > now());
end;
$$;

revoke all on function private.admin_user_counts_impl() from public, anon, authenticated;
grant execute on function private.admin_user_counts_impl() to authenticated;

create or replace function public.admin_user_counts()
returns table (total_users bigint, pending_drivers bigint, suspended_users bigint)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.admin_user_counts_impl();
$$;

revoke all on function public.admin_user_counts() from public, anon, authenticated;
grant execute on function public.admin_user_counts() to authenticated;

comment on function public.admin_user_counts() is
  'Number of accounts, pending driver applications and suspended accounts. Super admins only.';

commit;
