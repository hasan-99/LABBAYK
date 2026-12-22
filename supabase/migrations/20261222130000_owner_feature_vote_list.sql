-- «رأي الزباين بـ«جبلي من الشام»» opens a page for the app owner: the two totals and who voted
-- (name, phone or email, what they chose, when), newest first. The owner only; nobody else can read votes.
-- Needs feature_votes and owner_admin_activity (for private.activity_person_name) applied first.

create or replace function public.owner_feature_vote_list(p_feature text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_app_owner((select auth.uid())) then
    raise insufficient_privilege using message = 'Owner access required';
  end if;
  return jsonb_build_object(
    'liked', (select count(*) from public.feature_votes v where v.feature = p_feature and v.liked),
    'disliked', (select count(*) from public.feature_votes v where v.feature = p_feature and not v.liked),
    'votes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'user_id', t.user_id,
               'name', private.activity_person_name(t.user_id),
               'phone', coalesce(u.phone, ''),
               'email', coalesce(u.email, ''),
               'liked', t.liked,
               'at', t.updated_at)
             order by t.updated_at desc, t.user_id)
      from (select v.user_id, v.liked, v.updated_at
            from public.feature_votes v
            where v.feature = p_feature
            order by v.updated_at desc, v.user_id
            limit 300) t
      left join auth.users u on u.id = t.user_id), '[]'::jsonb));
end
$$;

revoke all on function public.owner_feature_vote_list(text) from public, anon;
grant execute on function public.owner_feature_vote_list(text) to authenticated;
