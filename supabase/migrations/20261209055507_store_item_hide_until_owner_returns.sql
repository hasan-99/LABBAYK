-- Item availability remains off until the store owner explicitly turns it back on.
-- Preserve currently hidden items while removing the old daily 5 am reset.
update public.store_items
set sold_out_until = now() + interval '100 years'
where sold_out_until > now();

create or replace function public.store_set_item_available(p_item_id uuid, p_available boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store uuid;
begin
  select store_id into v_store
  from public.store_items
  where id = p_item_id;

  if v_store is null or not private.is_store_owner(v_store) then
    raise exception 'Item not found';
  end if;

  update public.store_items
  set sold_out_until = case
    when p_available then null
    else now() + interval '100 years'
  end
  where id = p_item_id;
end;
$$;

revoke all on function public.store_set_item_available(uuid, boolean) from public, anon;
grant execute on function public.store_set_item_available(uuid, boolean) to authenticated;
