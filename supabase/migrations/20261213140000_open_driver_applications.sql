-- Let any signed-in customer apply to become a delivery driver from «حسابي», without an invite code.
-- The admin reviews the application with the existing review_driver_application (approve / reject).
--
-- Changes to existing tables:
--   * public.driver_profiles gets three nullable columns: first_name, last_name, vehicle_type.
--     Existing rows keep null in them; nothing else about the table changes.
--   * public.notifications: the source check also accepts two new alert types that have no order:
--     'driver_application' (to admins, when someone applies) and 'driver_application_result'
--     (to the applicant, when the admin approves or rejects). Existing rows and alert types are unchanged.
-- The invite-code flow (redeem_driver_invite) is unchanged.

alter table public.driver_profiles
  add column first_name text
    constraint driver_profiles_first_name_length check (first_name is null or char_length(first_name) between 2 and 40),
  add column last_name text
    constraint driver_profiles_last_name_length check (last_name is null or char_length(last_name) between 2 and 40),
  add column vehicle_type text
    constraint driver_profiles_vehicle_type_values check (vehicle_type is null or vehicle_type in ('none', 'bicycle', 'motorcycle', 'car'));

alter table public.notifications drop constraint notifications_source_or_announcement_check;
alter table public.notifications
  add constraint notifications_source_or_announcement_check
  check (
    (
      source_feedback_id is null
      and (
        ((source_event_id is null) <> (source_offer_id is null))
        or (
          source_event_id is null and source_offer_id is null and order_id is null
          and event_type in ('app_announcement', 'driver_application', 'driver_application_result')
        )
      )
    )
    or (
      source_feedback_id is not null
      and source_event_id is null
      and source_offer_id is null
      and order_id is null
      and event_type = 'app_feedback'
    )
  );

create or replace function private.submit_driver_application(
  p_first_name text,
  p_last_name text,
  p_age integer,
  p_phone text,
  p_vehicle_type text
)
returns public.driver_review_status language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_first text := regexp_replace(trim(coalesce(p_first_name, '')), '\s+', ' ', 'g');
  v_last text := regexp_replace(trim(coalesce(p_last_name, '')), '\s+', ' ', 'g');
  v_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_vehicle text := coalesce(nullif(trim(p_vehicle_type), ''), 'none');
  v_vehicle_label text;
  v_existing public.driver_review_status;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  if char_length(v_first) not between 2 and 40 then raise exception 'First name must be 2 to 40 characters'; end if;
  if char_length(v_last) not between 2 and 40 then raise exception 'Last name must be 2 to 40 characters'; end if;
  if p_age is null or p_age not between 18 and 80 then raise exception 'Age must be between 18 and 80'; end if;
  -- Accept 9XXXXXXXX, 09XXXXXXXX, 9639XXXXXXXX or 009639XXXXXXXX and store +9639XXXXXXXX.
  if v_digits ~ '^00963' then v_digits := substr(v_digits, 6);
  elsif v_digits ~ '^963' then v_digits := substr(v_digits, 4);
  elsif v_digits ~ '^0' then v_digits := substr(v_digits, 2);
  end if;
  if v_digits !~ '^9[0-9]{8}$' then raise exception 'Phone must be a Syrian mobile number'; end if;
  if v_vehicle not in ('none', 'bicycle', 'motorcycle', 'car') then raise exception 'Invalid vehicle type'; end if;

  select review_status into v_existing from public.driver_profiles where user_id = v_user_id for update;
  if found then
    -- Sending again while waiting (double tap, retry after a lost reply) is not an error.
    if v_existing in ('pending', 'approved') then return v_existing; end if;
    raise exception 'Driver application already reviewed';
  end if;

  v_vehicle_label := case v_vehicle when 'bicycle' then 'دراجة هوائية' when 'motorcycle' then 'موتور' when 'car' then 'سيارة' end;

  insert into public.driver_profiles(user_id, review_status, first_name, last_name, age, phone_e164, vehicle_type, vehicle_description)
    values (v_user_id, 'pending', v_first, v_last, p_age, '+963' || v_digits, v_vehicle, v_vehicle_label);
  insert into public.user_roles(user_id, role) values (v_user_id, 'driver_pending') on conflict do nothing;
  -- Fill the account name only when the customer has not set one.
  update public.profiles set display_name = left(v_first || ' ' || v_last, 120), updated_at = now()
    where id = v_user_id and trim(display_name) = '';

  begin
    insert into public.notifications(recipient_id, event_type, title, body)
      select ur.user_id, 'driver_application', 'طلب انضمام سائق جديد',
             v_first || ' ' || v_last || ' · ' || p_age || ' سنة · ' || coalesce(v_vehicle_label, 'بدون وسيلة توصيل')
      from public.user_roles ur
      where ur.role = 'super_admin' and ur.user_id <> v_user_id;
  exception when others then
    -- An alert problem must never block the application itself from being saved.
    raise warning 'Driver application alert failed for %: %', v_user_id, sqlerrm;
  end;

  return 'pending'::public.driver_review_status;
end;
$$;
revoke all on function private.submit_driver_application(text, text, integer, text, text) from public, anon;
grant execute on function private.submit_driver_application(text, text, integer, text, text) to authenticated;

create or replace function public.submit_driver_application(
  p_first_name text,
  p_last_name text,
  p_age integer,
  p_phone text,
  p_vehicle_type text default 'none'
)
returns public.driver_review_status language sql security invoker set search_path = '' as $$
  select private.submit_driver_application(p_first_name, p_last_name, p_age, p_phone, p_vehicle_type);
$$;
revoke all on function public.submit_driver_application(text, text, integer, text, text) from public, anon;
grant execute on function public.submit_driver_application(text, text, integer, text, text) to authenticated;

-- Tell the applicant when the admin answers a pending application (approve or reject).
create or replace function private.notify_driver_application_result()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.review_status = 'pending' and new.review_status in ('approved', 'rejected') then
    insert into public.notifications(recipient_id, event_type, title, body)
      values (
        new.user_id,
        'driver_application_result',
        case new.review_status when 'approved' then 'تم قبول طلبك كسائق توصيل' else 'بخصوص طلبك كسائق توصيل' end,
        case new.review_status
          when 'approved' then 'أهلاً بك بفريق لَبّيك! افتح التطبيق لتبدأ استقبال الطلبات.'
          else 'نعتذر، لم تتم الموافقة على طلبك حالياً.'
        end
      );
  end if;
  return new;
exception when others then
  raise warning 'Driver application result alert failed for %: %', new.user_id, sqlerrm;
  return new;
end;
$$;
revoke all on function private.notify_driver_application_result() from public, anon, authenticated;
create trigger driver_profiles_application_result_alert
  after update of review_status on public.driver_profiles
  for each row execute function private.notify_driver_application_result();
