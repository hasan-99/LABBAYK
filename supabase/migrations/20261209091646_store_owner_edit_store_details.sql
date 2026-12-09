-- Store owners may update only their store's public location and hours.
create or replace function public.store_update_details(
  p_store_id uuid,
  p_area text,
  p_open_hour smallint,
  p_close_hour smallint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_area text := nullif(btrim(coalesce(p_area, '')), '');
begin
  if not private.is_store_owner(p_store_id) then raise exception 'Store not found'; end if;
  if v_area is null or char_length(v_area) > 80 then raise exception 'Invalid area'; end if;
  if p_open_hour is null or p_open_hour not between 0 and 23
     or p_close_hour is null or p_close_hour not between 0 and 23 then
    raise exception 'Invalid hours';
  end if;

  update public.stores
    set area = v_area, open_hour = p_open_hour, close_hour = p_close_hour
    where id = p_store_id;
  if not found then raise exception 'Store not found'; end if;
end;
$$;
revoke all on function public.store_update_details(uuid, text, smallint, smallint) from public, anon;
grant execute on function public.store_update_details(uuid, text, smallint, smallint) to authenticated;
