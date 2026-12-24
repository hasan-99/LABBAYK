-- «الأكتر طلباً»: the items customers ordered most from the shops, shown on the home page.
-- The app owner switches it on from «عروض لَبّيك». Shop orders carry their items as text lines
-- («• 2 × شاورما دجاج — …»), so an order counts for an item when its text has that item's line.
-- Today's orders are used when at least two items reached three orders today; otherwise the last
-- seven days. With too few orders nothing is shown, so the list never shows empty or tiny numbers.
alter table public.app_offers add column if not exists top_ordered_enabled boolean not null default false;

create or replace function private.top_ordered_items(p_since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('item_id', t.id, 'store_id', t.store_id, 'name', t.name, 'emoji', t.emoji,
    'image_path', t.image_path, 'orders', t.n) order by t.n desc, t.name), '[]'::jsonb)
  from (
    select si.id, si.store_id, si.name, si.emoji, si.image_path, count(o.id) as n
    from public.orders o
    join public.stores s on s.id = o.store_id and s.visible
    join public.store_items si on si.store_id = o.store_id
    where o.created_at >= p_since and o.status <> 'cancelled'
      and position('× ' || si.name || ' — ' in o.request_text) > 0
    group by si.id, si.store_id, si.name, si.emoji, si.image_path
    having count(o.id) >= 3
    order by count(o.id) desc, si.name
    limit 3
  ) t;
$$;
revoke all on function private.top_ordered_items(timestamptz) from public, anon, authenticated;

create or replace function private.top_ordered_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_enabled boolean;
  v_items jsonb;
  v_period text := 'today';
begin
  select o.top_ordered_enabled into v_enabled from public.app_offers o where o.id = 1;
  if not coalesce(v_enabled, false) then
    return jsonb_build_object('enabled', false, 'period', null, 'items', '[]'::jsonb);
  end if;
  v_items := private.top_ordered_items(date_trunc('day', now() at time zone 'Asia/Damascus') at time zone 'Asia/Damascus');
  if jsonb_array_length(v_items) < 2 then
    v_period := 'week';
    v_items := private.top_ordered_items(now() - interval '7 days');
  end if;
  if jsonb_array_length(v_items) < 2 then
    return jsonb_build_object('enabled', true, 'period', null, 'items', '[]'::jsonb);
  end if;
  return jsonb_build_object('enabled', true, 'period', v_period, 'items', v_items);
end;
$$;
revoke all on function private.top_ordered_state() from public, anon, authenticated;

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

-- App owner only: show or hide the list on the customers' home page.
create or replace function public.set_top_ordered(p_enabled boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_actor uuid := auth.uid(); v_before boolean;
begin
  if not private.is_app_owner(v_actor) then raise exception 'Only the app owner can change this'; end if;
  if p_enabled is null then raise exception 'Enabled flag is required'; end if;
  select o.top_ordered_enabled into v_before from public.app_offers o where o.id = 1 for update;
  if not found then raise exception 'Offers row is missing'; end if;
  update public.app_offers set top_ordered_enabled = p_enabled, updated_by = v_actor, updated_at = now() where id = 1;
  insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason, before_data, after_data)
    values (v_actor, 'set_top_ordered', 'app_offer', '1', 'Most ordered list switched',
      jsonb_build_object('enabled', v_before), jsonb_build_object('enabled', p_enabled));
  return private.top_ordered_state();
end;
$$;
revoke all on function public.set_top_ordered(boolean) from public, anon;
grant execute on function public.set_top_ordered(boolean) to authenticated;

notify pgrst, 'reload schema';
