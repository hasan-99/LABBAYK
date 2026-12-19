-- The administrator can stop a customer account from sending new orders. The account still signs in and sees
-- its orders; orders already open go on as usual. Only a new order is refused, with «Customer is blocked from
-- ordering». The block also remembers the account's mobile number and e-mail, so a new account made with the
-- same number or e-mail is refused too. Safe to run more than once.

begin;

-- ---------------------------------------------------------------- 1. the list of blocked customers
create table if not exists public.order_blocks (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users(id) on delete set null,
  phone text not null default '',   -- digits only, without the country code or a leading zero
  email text not null default '',   -- lower case
  name text not null default '',
  reason text not null default '' check (char_length(reason) <= 300),
  blocked_by uuid references auth.users(id) on delete set null,
  blocked_at timestamptz not null default now()
);
create unique index if not exists order_blocks_user_idx on public.order_blocks (user_id) where user_id is not null;
create index if not exists order_blocks_phone_idx on public.order_blocks (phone) where phone <> '';
create index if not exists order_blocks_email_idx on public.order_blocks (email) where email <> '';
create index if not exists order_blocks_blocked_by_idx on public.order_blocks (blocked_by) where blocked_by is not null;
alter table public.order_blocks enable row level security;
revoke all on table public.order_blocks from public, anon, authenticated;

-- A number is compared without the country code or the leading zero: 0944…, 944… and +963944… are the same.
create or replace function private.order_block_phone(p_phone text)
returns text language sql immutable set search_path = ''
as $$ select pg_catalog.regexp_replace(pg_catalog.regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), '^(00963|963|0)', ''); $$;
revoke all on function private.order_block_phone(text) from public, anon, authenticated;

create or replace function private.is_order_blocked(p_user_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.order_blocks b where b.user_id = p_user_id
  ) or exists (
    select 1 from auth.users u
    join public.order_blocks b
      on (b.phone <> '' and b.phone = private.order_block_phone(u.phone))
      or (b.email <> '' and b.email = pg_catalog.lower(coalesce(u.email, '')))
    where u.id = p_user_id
  );
$$;
revoke all on function private.is_order_blocked(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- 2. a blocked customer's new order is refused
create or replace function private.refuse_order_from_blocked_customer()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if private.is_order_blocked(new.customer_id) then
    raise exception 'Customer is blocked from ordering';
  end if;
  return new;
end;
$$;
revoke all on function private.refuse_order_from_blocked_customer() from public, anon, authenticated;

drop trigger if exists orders_blocked_customer_refused on public.orders;
create trigger orders_blocked_customer_refused
  before insert on public.orders
  for each row execute function private.refuse_order_from_blocked_customer();

-- ---------------------------------------------------------------- 3. the administrator's page
-- The blocked list, newest first.
create or replace function public.admin_order_blocks_overview()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  return jsonb_build_object('blocked', coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', b.id, 'user_id', b.user_id,
      'name', coalesce(nullif(pg_catalog.btrim(coalesce(p.display_name, '')), ''), b.name),
      'phone', b.phone, 'email', b.email, 'reason', b.reason, 'blocked_at', b.blocked_at,
      'account_deleted', b.user_id is null) order by b.blocked_at desc, b.id desc)
    from (select * from public.order_blocks order by blocked_at desc, id desc limit 200) b
    left join public.profiles p on p.id = b.user_id), '[]'::jsonb));
end;
$$;
revoke all on function public.admin_order_blocks_overview() from public, anon;
grant execute on function public.admin_order_blocks_overview() to authenticated;

-- Customer accounts by name, mobile number or e-mail, each with whether it is blocked now.
create or replace function public.admin_find_accounts_to_block(p_query text)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_query text := lower(btrim(translate(coalesce(p_query, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')));
  v_digits text;
  v_people jsonb;
  v_total integer;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if char_length(v_query) < 2 then return jsonb_build_object('people', '[]'::jsonb, 'more', false); end if;
  if char_length(v_query) > 80 then v_query := left(v_query, 80); end if;

  v_digits := regexp_replace(v_query, '[^0-9]', '', 'g');
  if v_query ~ '^[0-9+ ()-]+$' then
    v_digits := regexp_replace(v_digits, '^(00963|963|0)', '');
  else
    v_digits := '';
  end if;

  with matched as (
    select u.id, btrim(coalesce(p.display_name, '')) as name,
           coalesce(u.phone, '') as phone, coalesce(u.email, '') as email
    from auth.users u
    left join public.profiles p on p.id = u.id
    where not exists (select 1 from public.user_roles r
                      where r.user_id = u.id and r.role <> 'customer'::public.app_role)
      and (
        position(v_query in lower(coalesce(p.display_name, ''))) > 0
        or position(v_query in lower(coalesce(u.email, ''))) > 0
        or (char_length(v_digits) >= 2
            and position(v_digits in regexp_replace(coalesce(u.phone, ''), '[^0-9]', '', 'g')) > 0)
      )
  ), listed as (
    select * from matched order by (name = ''), lower(name), id limit 12
  )
  select coalesce((select jsonb_agg(jsonb_build_object('user_id', l.id, 'name', l.name, 'phone', l.phone, 'email', l.email,
                                                       'blocked', private.is_order_blocked(l.id))
                            order by (l.name = ''), lower(l.name), l.id) from listed l), '[]'::jsonb),
         (select count(*) from matched)
    into v_people, v_total;
  return jsonb_build_object('people', v_people, 'more', v_total > 12);
end;
$$;
revoke all on function public.admin_find_accounts_to_block(text) from public, anon;
grant execute on function public.admin_find_accounts_to_block(text) to authenticated;

create or replace function public.admin_block_customer_orders(p_user_id uuid, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := left(btrim(coalesce(p_reason, '')), 300);
  v_name text;
  v_phone text;
  v_email text;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  if p_user_id is null then raise exception 'Account not found'; end if;
  select btrim(coalesce(p.display_name, '')), private.order_block_phone(u.phone), lower(coalesce(u.email, ''))
    into v_name, v_phone, v_email
    from auth.users u left join public.profiles p on p.id = u.id
    where u.id = p_user_id;
  if not found then raise exception 'Account not found'; end if;
  if exists (select 1 from public.user_roles r where r.user_id = p_user_id and r.role <> 'customer'::public.app_role) then
    raise exception 'Account is not a customer account';
  end if;

  insert into public.order_blocks(user_id, phone, email, name, reason, blocked_by)
    values (p_user_id, v_phone, v_email, v_name, v_reason, v_actor)
    on conflict (user_id) where user_id is not null do nothing;
  if found then
    insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
      values (v_actor, 'block_customer_orders', 'user', p_user_id::text,
        case when char_length(v_reason) >= 5 then v_reason else 'حظر زبون من الطلب' end,
        jsonb_build_object('blocked', false), jsonb_build_object('blocked', true));
  end if;
  return public.admin_order_blocks_overview();
end;
$$;
revoke all on function public.admin_block_customer_orders(uuid, text) from public, anon;
grant execute on function public.admin_block_customer_orders(uuid, text) to authenticated;

create or replace function public.admin_unblock_customer_orders(p_block_id bigint)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_block public.order_blocks%rowtype;
begin
  if not private.is_admin() then raise exception 'Administrator access required'; end if;
  delete from public.order_blocks where id = p_block_id returning * into v_block;
  if found then
    insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
      values (v_actor, 'unblock_customer_orders', 'user', coalesce(v_block.user_id::text, 'block-' || v_block.id::text),
        'فك حظر زبون من الطلب', jsonb_build_object('blocked', true), jsonb_build_object('blocked', false));
  end if;
  return public.admin_order_blocks_overview();
end;
$$;
revoke all on function public.admin_unblock_customer_orders(bigint) from public, anon;
grant execute on function public.admin_unblock_customer_orders(bigint) to authenticated;

notify pgrst, 'reload schema';

commit;
