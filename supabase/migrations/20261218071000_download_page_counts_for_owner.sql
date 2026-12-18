-- The download-page numbers, readable only by the app owner's own admin account.
-- Other admins (and everyone else) get null, and the app then shows nothing.
-- The owner is recognised by the SHA-256 of the account's sign-in email, so the
-- address itself is not written in this public repository.

create or replace function public.get_download_page_counts()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with me as (
    select 1
    from auth.users u
    join public.user_roles r on r.user_id = u.id and r.role = 'super_admin'::public.app_role
    where u.id = (select auth.uid())
      and encode(sha256(convert_to(lower(u.email), 'UTF8')), 'hex')
          = 'dc9b882ed867e2daba9ea82eeb06a492f0839d183baf8d85aae32842aa0db399'
  ),
  today as (select (now() at time zone 'Asia/Damascus')::date as d),
  spans(span, since) as (
    select 'today', d from today
    union all select 'week', d - 6 from today
    union all select 'all', date '2000-01-01'
  ),
  sums as (
    select s.span,
           coalesce(sum(c.total) filter (where c.event = 'open'), 0)  as opened,
           coalesce(sum(c.total) filter (where c.event = 'start'), 0) as started,
           coalesce(sum(c.total) filter (where c.event = 'done'), 0)  as finished,
           coalesce(sum(c.total) filter (where c.event = 'store'), 0) as store
    from spans s
    left join public.download_page_counts c on c.day >= s.since
    group by s.span
  )
  select case when exists (select 1 from me) then (
    select jsonb_object_agg(span, jsonb_build_object(
      'open', opened, 'start', started, 'done', finished, 'store', store))
    from sums
  ) end;
$$;

revoke all on function public.get_download_page_counts() from public, anon;
grant execute on function public.get_download_page_counts() to authenticated;
