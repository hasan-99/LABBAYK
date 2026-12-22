-- The app owner switches another admin between «متاح للشغل» and «مو متاح للشغل» from «الأدمنية».
-- It is the same switch the admin has on their own account page, so the admin can still change it back.
-- Nothing is sent to anyone. Returns the admins, like the other owner actions.

create or replace function public.owner_set_admin_duty(p_user_id uuid, p_available boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app_owner((select auth.uid())) then
    raise insufficient_privilege using message = 'Owner access required';
  end if;
  if p_available is null then
    raise exception 'Invalid value';
  end if;
  if p_user_id is null or not exists (select 1 from public.user_roles r where r.user_id = p_user_id and r.role = 'super_admin'::public.app_role) then
    raise exception 'Admin not found';
  end if;
  if private.admin_available(p_user_id) is distinct from p_available then
    insert into public.admin_duty (user_id, available) values (p_user_id, p_available)
    on conflict (user_id) do update set available = excluded.available, updated_at = now();
    insert into public.admin_audit_log(actor_id, action, entity_type, entity_id, reason)
      values ((select auth.uid()), case when p_available then 'owner_admin_available' else 'owner_admin_unavailable' end,
              'user', p_user_id::text, 'Owner changed the admin availability');
  end if;
  return private.admin_team();
end
$$;

revoke all on function public.owner_set_admin_duty(uuid, boolean) from public, anon;
grant execute on function public.owner_set_admin_duty(uuid, boolean) to authenticated;
