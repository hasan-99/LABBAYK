-- Only the authenticated Edge Function (using its service key) may manage challenges.
create table private.phone_link_challenges (
  id uuid primary key,
  account uuid not null references auth.users(id) on delete cascade,
  phone text not null check (phone ~ '^9639[0-9]{8}$'),
  digest text check (digest ~ '^[a-f0-9]{64}$'),
  issued timestamptz not null default clock_timestamp(),
  attempts smallint not null default 0
);
create index phone_link_account on private.phone_link_challenges(account, issued);
create index phone_link_target on private.phone_link_challenges(phone, issued);
create index phone_link_time on private.phone_link_challenges(issued);
alter table private.phone_link_challenges enable row level security;
revoke all on private.phone_link_challenges from public, anon, authenticated;

create function public.phone_link_step(
  op text, uid uuid, target text, challenge uuid, proof text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  item private.phone_link_challenges;
  t timestamptz;
begin
  perform pg_advisory_xact_lock(27101, hashtext(uid::text));
  perform pg_advisory_xact_lock(27102, hashtext(target));
  t := clock_timestamp();
  if op = 'finish' then
    update private.phone_link_challenges set digest=null where phone=target and digest is not null;
    return 'ok';
  end if;
  if op = 'cancel' then
    update private.phone_link_challenges set digest=null where id=challenge and account=uid;
    return 'failed';
  end if;
  if exists(select 1 from auth.users where phone=target) then
    return 'taken';
  end if;
  if proof is null then return 'invalid'; end if;
  if op = 'send' then
    delete from private.phone_link_challenges where issued < t - interval '1 hour';
    if exists(select 1 from private.phone_link_challenges where account=uid and issued>t-interval '60 seconds')
      or (select count(*) from private.phone_link_challenges where account=uid) >= 6
      or (select count(*) from private.phone_link_challenges where phone=target) >= 10
    then return 'limited'; end if;
    update private.phone_link_challenges set digest=null where account=uid and digest is not null;
    insert into private.phone_link_challenges(id,account,phone,digest) values(challenge,uid,target,proof);
    return 'ok';
  end if;
  if op <> 'verify' then return 'invalid'; end if;
  select * into item from private.phone_link_challenges
    where id=challenge and account=uid and phone=target for update;
  if not found then return 'invalid'; end if;
  if item.attempts>=5 then return 'locked'; end if;
  if item.digest is null or item.issued <= t-interval '5 minutes' then return 'expired'; end if;
  if item.digest <> proof then
    update private.phone_link_challenges set attempts=attempts+1,
      digest=case when attempts>=4 then null else digest end where id=challenge;
    return case when item.attempts>=4 then 'locked' else 'invalid' end;
  end if;
  -- Consume before the Auth admin call. auth.users.phone is unique across accounts.
  update private.phone_link_challenges set digest=null where id=challenge;
  return 'verified';
end $$;
revoke all on function public.phone_link_step(text,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function public.phone_link_step(text,uuid,text,uuid,text) to service_role;
