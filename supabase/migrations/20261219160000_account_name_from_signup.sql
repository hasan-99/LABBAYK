-- The name a person writes at sign-up is saved on the sign-in account first, then copied to the
-- profile row by the app. When that second step did not get through (weak network, app closed),
-- the profile stayed without a name: «بدون اسم» for the administrator and the driver.
-- Here: fill the empty profile names from the sign-in accounts, and keep doing it automatically.

begin;

-- ---------------------------------------------------------------- 1. the names already there
update public.profiles p
set display_name = left(btrim(coalesce(
      nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'name'), ''))), 120)
from auth.users u
where u.id = p.id
  and btrim(p.display_name) = ''
  and coalesce(
      nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
      nullif(btrim(u.raw_user_meta_data ->> 'name'), '')) is not null;

-- ---------------------------------------------------------------- 2. from now on
-- Only an empty profile name is filled; a name the person edited later is never replaced.
create or replace function private.fill_profile_name_from_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := left(btrim(coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
    '')), 120);
  if v_name <> '' then
    update public.profiles set display_name = v_name where id = new.id and btrim(display_name) = '';
  end if;
  return new;
exception when others then
  -- signing in must never fail because of the name
  return new;
end;
$$;
revoke all on function private.fill_profile_name_from_signup() from public, anon, authenticated;

drop trigger if exists auth_user_name_to_profile on auth.users;
create trigger auth_user_name_to_profile
  after update of raw_user_meta_data on auth.users
  for each row
  when (new.raw_user_meta_data is distinct from old.raw_user_meta_data)
  execute function private.fill_profile_name_from_signup();

commit;
