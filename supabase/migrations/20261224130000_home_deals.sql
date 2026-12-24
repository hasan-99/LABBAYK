-- «عروض اليوم»: the shops' offers on the customers' home page as a row of cards, instead of the one
-- card that turns. The app owner switches it on from «عروض لَبّيك»; it is off until then, and a phone
-- that is told nothing keeps the card it always had. The offers themselves are the ones the app
-- already reads (price cuts and gift offers of the shops), so this adds only the switch.
alter table public.app_offers add column if not exists home_deals_enabled boolean not null default false;

create or replace function private.home_deals_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('enabled', coalesce((select o.home_deals_enabled from public.app_offers o where o.id = 1), false));
$$;
revoke all on function private.home_deals_state() from public, anon, authenticated;

-- The app reads the delivery hours once when it opens: whatever else the home page needs rides along
-- in the same answer, so it costs no extra request. Each part is looked up when the function runs, so
-- the migrations that add them can be applied in any order, and none of them can break the answer.
create or replace function public.get_delivery_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v jsonb := private.delivery_state(now()); v_part jsonb;
begin
  if to_regprocedure('private.delivery_time_offer_state(timestamp with time zone)') is not null then
    begin
      execute 'select private.delivery_time_offer_state(now())' into v_part;
      v := v || jsonb_build_object('time_offer', v_part);
    exception when others then null;
    end;
  end if;
  if to_regprocedure('private.top_ordered_state()') is not null then
    begin
      execute 'select private.top_ordered_state()' into v_part;
      v := v || jsonb_build_object('top_ordered', v_part);
    exception when others then null;
    end;
  end if;
  if to_regprocedure('private.home_deals_state()') is not null then
    begin
      execute 'select private.home_deals_state()' into v_part;
      v := v || jsonb_build_object('home_deals', v_part);
    exception when others then null;
    end;
  end if;
  return v;
end;
$$;
revoke all on function public.get_delivery_status() from public, anon;
grant execute on function public.get_delivery_status() to authenticated;

-- App owner only: show the shops' offers as a row of cards on the customers' home page, or as before.
create or replace function public.set_home_deals(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_actor uuid := auth.uid(); v_before boolean;
begin
  if not private.is_app_owner(v_actor) then raise exception 'Only the app owner can change this'; end if;
  if p_enabled is null then raise exception 'Enabled flag is required'; end if;
  select o.home_deals_enabled into v_before from public.app_offers o where o.id = 1 for update;
  if not found then raise exception 'Offers row is missing'; end if;
  update public.app_offers set home_deals_enabled = p_enabled, updated_by = v_actor, updated_at = now() where id = 1;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
    values (v_actor, 'set_home_deals', 'app_offer', '1', 'Home offers row switched',
      jsonb_build_object('enabled', v_before), jsonb_build_object('enabled', p_enabled));
  return private.home_deals_state();
end;
$$;
revoke all on function public.set_home_deals(boolean) from public, anon;
grant execute on function public.set_home_deals(boolean) to authenticated;

notify pgrst, 'reload schema';
