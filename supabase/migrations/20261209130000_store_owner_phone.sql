-- The store owner's own phone number, so the administrators can call him. He sets it from his app; it is readable
-- by himself and by administrators only (store_owners rows are already private to them).
alter table public.store_owners add column phone text check (phone is null or phone ~ '^\+?[0-9]{7,15}$');

create function public.store_set_owner_phone(p_store_id uuid, p_phone text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
begin
  if v_phone is not null and v_phone !~ '^\+?[0-9]{7,15}$' then raise exception 'Invalid phone number'; end if;
  update public.store_owners set phone = v_phone where store_id = p_store_id and user_id = auth.uid();
  if not found then raise exception 'Store not found'; end if;
end;
$$;
revoke all on function public.store_set_owner_phone(uuid, text) from public, anon;
grant execute on function public.store_set_owner_phone(uuid, text) to authenticated;
