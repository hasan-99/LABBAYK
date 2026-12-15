-- Sign in with a phone number and a password. The SMS code is only needed the first time
-- (to prove the number) and when the password is forgotten. One password per account, so
-- the same password works with the email and with the confirmed phone number.
-- Safe to run more than once.

-- Who asked how a number signs in, for a soft per-address limit. Old rows are dropped as we go.
create table if not exists private.phone_login_lookups (
  ip text not null,
  at timestamptz not null default clock_timestamp()
);
create index if not exists phone_login_lookups_ip_at on private.phone_login_lookups(ip, at);
create index if not exists phone_login_lookups_at on private.phone_login_lookups(at);
alter table private.phone_login_lookups enable row level security;
revoke all on private.phone_login_lookups from public, anon, authenticated;

-- How a number signs in:
--   'password' : an account with this confirmed number and a password  → ask for the password
--   'code'     : an account with this number and no password yet       → SMS code, then set a password
--   'new'      : no account with this number                           → name, SMS code, set a password
--   'unknown'  : too many questions from this address                  → the app offers both ways
--   'invalid'  : not a Syrian mobile number
-- It says no more than Supabase's own code endpoint already does, and never sends anything.
create or replace function public.phone_login_method(p_phone text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '^\+', '');
  v_ip text;
  v_password boolean;
  v_confirmed boolean;
begin
  if v_phone !~ '^9639[0-9]{8}$' then return 'invalid'; end if;

  -- Many people here share one address (mobile networks), so the limit is generous, and being
  -- over it never blocks a sign-in: the app just shows the password and the code choice together.
  begin
    v_ip := nullif(trim(split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1)), '');
  exception when others then v_ip := null;
  end;
  if v_ip is not null then
    delete from private.phone_login_lookups where at < clock_timestamp() - interval '1 hour';
    if (select count(*) from private.phone_login_lookups where ip = v_ip and at > clock_timestamp() - interval '10 minutes') >= 40 then
      return 'unknown';
    end if;
    insert into private.phone_login_lookups(ip) values (v_ip);
  end if;

  select coalesce(u.encrypted_password, '') <> '', u.phone_confirmed_at is not null
    into v_password, v_confirmed
    from auth.users u where u.phone = v_phone
    limit 1;
  if not found then return 'new'; end if;
  return case when v_password and v_confirmed then 'password' else 'code' end;
end $$;
revoke all on function public.phone_login_method(text) from public;
grant execute on function public.phone_login_method(text) to anon, authenticated;

-- Whether the signed-in account has a password (so the app can ask a phone account to make one).
create or replace function public.my_password_set()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select coalesce(u.encrypted_password, '') <> '' from auth.users u where u.id = auth.uid()), false)
$$;
revoke all on function public.my_password_set() from public, anon;
grant execute on function public.my_password_set() to authenticated;

notify pgrst, 'reload schema';
