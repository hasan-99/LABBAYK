-- Saving a customer's delivery address in one request instead of up to four
-- (check linked orders, archive the old row, insert the new copy, roll back on failure).
-- Same rules as the app had: an address already used by an order is never rewritten;
-- it is kept for those orders and a new copy becomes the default.
-- Runs as the caller (security invoker), so the existing row-level security still applies.
begin;

create or replace function public.save_customer_address(
  p_address_id uuid,
  p_label text,
  p_city text,
  p_neighborhood text,
  p_landmark text,
  p_contact_phone text,
  p_governorate text default 'ريف دمشق'
) returns public.addresses
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_old public.addresses%rowtype;
  v_new public.addresses%rowtype;
  v_used boolean;
  v_first boolean;
  v_landmark text := nullif(btrim(coalesce(p_landmark, '')), '');
begin
  if v_user is null then raise exception 'Authentication required'; end if;

  if p_address_id is null then
    select not exists(select 1 from public.addresses where user_id = v_user) into v_first;
    insert into public.addresses (user_id, zone_id, label, governorate, city, neighborhood, landmark, contact_phone, is_default)
    values (v_user, null, btrim(p_label), btrim(p_governorate), btrim(p_city), btrim(p_neighborhood), v_landmark, btrim(p_contact_phone), v_first)
    returning * into v_new;
    return v_new;
  end if;

  select * into v_old from public.addresses where id = p_address_id and user_id = v_user for update;
  if not found then raise exception 'Address not found'; end if;

  select exists(select 1 from public.orders where address_id = v_old.id) into v_used;
  if v_used then
    -- Keep the old row for the orders that point at it; the new copy becomes the default.
    update public.addresses set is_default = false where user_id = v_user and is_default;
    insert into public.addresses (user_id, zone_id, label, governorate, city, neighborhood, street, landmark, building, floor, contact_phone, is_default)
    values (v_user, null, btrim(p_label), btrim(p_governorate), btrim(p_city), btrim(p_neighborhood), v_old.street, v_landmark, v_old.building, v_old.floor, btrim(p_contact_phone), true)
    returning * into v_new;
  else
    update public.addresses
      set label = btrim(p_label), governorate = btrim(p_governorate), city = btrim(p_city),
          neighborhood = btrim(p_neighborhood), landmark = v_landmark, contact_phone = btrim(p_contact_phone)
      where id = v_old.id
      returning * into v_new;
  end if;
  return v_new;
end;
$$;

revoke all on function public.save_customer_address(uuid, text, text, text, text, text, text) from public, anon;
grant execute on function public.save_customer_address(uuid, text, text, text, text, text, text) to authenticated;

commit;
