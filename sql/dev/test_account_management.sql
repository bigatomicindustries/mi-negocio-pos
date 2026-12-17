begin;
-- All writes in this test are rolled back, including synthetic auth records.
insert into auth.users(id,email,aud,role)
values ('00000000-0000-4000-8000-000000000a01','account-qa-a@example.invalid','authenticated','authenticated'),
       ('00000000-0000-4000-8000-000000000b01','account-qa-b@example.invalid','authenticated','authenticated');
insert into auth.sessions(id,user_id,created_at,updated_at,user_agent)
values ('00000000-0000-4000-8000-000000000a02','00000000-0000-4000-8000-000000000a01',now(),now(),'QA current'),
       ('00000000-0000-4000-8000-000000000a03','00000000-0000-4000-8000-000000000a01',now()-interval '1 day',now(),'QA other'),
       ('00000000-0000-4000-8000-000000000b02','00000000-0000-4000-8000-000000000b01',now(),now(),'QA unrelated');
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000a01","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000a02"}',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000a01',true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.get_my_account_sessions())<>2 then raise exception 'session isolation failed';end if;
  if (select count(*) from public.get_my_account_sessions() where current_session)<>1 then raise exception 'current session mismatch';end if;
  perform public.record_my_account_access();
  perform public.record_my_account_access();
  if (select count(*) from public.get_my_account_access_history())<>2 then raise exception 'history ownership or deduplication failed';end if;
  if exists(select 1 from public.get_my_account_access_history() where browser='QA unrelated') then raise exception 'other account leaked';end if;
end $$;
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000a01","role":"authenticated","session_id":"00000000-0000-4000-8000-000000000b02"}',true);
set local role authenticated;
do $$ begin
  if exists(select 1 from public.get_my_account_sessions()) or exists(select 1 from public.get_my_account_access_history()) then raise exception 'foreign session id accepted';end if;
end $$;
reset role;
-- Check own name updates and role changes using a valid DEV profile only.
do $$
declare actor uuid; n int;
begin
  select id into actor from public.profiles where active and (pos_private.trial_end(business_id) is null or pos_private.trial_end(business_id)>statement_timestamp()) limit 1;
  if actor is null then raise exception 'No eligible DEV profile';end if;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  update public.profiles set full_name='QA rollback profile' where id=actor;
  get diagnostics n=row_count;
  if n<>1 then raise exception 'own name update failed'; end if;
  update public.profiles set full_name='QA unauthorized' where id<>actor;
  get diagnostics n=row_count;
  if n<>0 then raise exception 'cross account update allowed';end if;
  begin
    update public.profiles set role='admin' where id=actor;
    raise exception 'role change permitted';
  exception when insufficient_privilege then null;end;
  begin
    update public.profiles set full_name=' ' where id=actor;
    raise exception 'empty name allowed';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
end $$;
select 'PASS: session and history isolation, current session, duplicate history, name only and invalid name rejection' as result;
rollback;