-- One person, one account.
-- A new account made with a phone number is refused when that number is already saved on an
-- existing account: a driver's profile number, a store owner's number, or a contact number on
-- one of a customer's addresses. The app then tells the person to sign in to that account (by
-- email) and confirm the number from «حسابي», after which they can sign in by phone too.
--
-- Runs as the Supabase "Before User Created" auth hook. Turn it on in the dashboard:
-- Authentication > Hooks > Before User Created > Postgres > public.hook_before_user_created.
-- Linking a number to an existing account (phone change) does not create a user, so it is not
-- affected.

-- The 9 national digits of a Syrian mobile (9xxxxxxxx), whatever way it was written, or null.
create or replace function private.syrian_mobile_national(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select substring(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g') from '^(?:00963|963|0)?(9[0-9]{8})$')
$$;

revoke execute on function private.syrian_mobile_national(text) from public, anon, authenticated;

create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_national text := private.syrian_mobile_national(event->'user'->>'phone');
begin
  -- Email sign-ups and anything that is not a Syrian mobile go ahead as before.
  if v_national is null then
    return '{}'::jsonb;
  end if;

  if exists (select 1 from public.driver_profiles d where private.syrian_mobile_national(d.phone_e164) = v_national)
     or exists (select 1 from public.store_owners o where private.syrian_mobile_national(o.phone) = v_national)
     or exists (select 1 from public.addresses a where private.syrian_mobile_national(a.contact_phone) = v_national) then
    -- The app reads this exact message (isPhoneOnExistingAccountError) and explains it in Arabic.
    return jsonb_build_object('error', jsonb_build_object('http_code', 400, 'message', 'phone_saved_on_existing_account'));
  end if;

  return '{}'::jsonb;
end;
$$;

grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
