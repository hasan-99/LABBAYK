-- «الشكل الحيّ»: one switch, set by an administrator, that turns the customer app's new look on or off
-- for everyone (the moving home banner, the small animations, the store page). Off by default, so
-- nothing changes until an administrator turns it on, and turning it off brings the old look back.

create table if not exists public.app_look (
  id boolean primary key default true check (id),
  living boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
insert into public.app_look (id) values (true) on conflict (id) do nothing;
alter table public.app_look enable row level security;
revoke all on public.app_look from public, anon, authenticated;

create or replace function public.get_app_look()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('living', coalesce((select l.living from public.app_look l where l.id), false));
$$;
revoke all on function public.get_app_look() from public, anon;
grant execute on function public.get_app_look() to authenticated;

create or replace function public.set_app_look(p_living boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_living is null then raise exception 'Choose on or off'; end if;
  insert into public.app_look (id, living, updated_at, updated_by)
  values (true, p_living, now(), auth.uid())
  on conflict (id) do update set living = excluded.living, updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  return jsonb_build_object('living', p_living);
end;
$$;
revoke all on function public.set_app_look(boolean) from public, anon;
grant execute on function public.set_app_look(boolean) to authenticated;
