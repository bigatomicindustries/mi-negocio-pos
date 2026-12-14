-- Short-lived, single-use credentials for the scheduler. Store only the digest.
create table pos_internal.mp_recovery_calls (
 digest bytea primary key, expires_at timestamptz not null
);
revoke all on pos_internal.mp_recovery_calls from public,anon,authenticated,service_role;
create function pos_internal.issue_mp_recovery_call() returns text
 language plpgsql security definer set search_path='' as $$
declare nonce text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-','');
begin
 delete from pos_internal.mp_recovery_calls where expires_at<=clock_timestamp();
 insert into pos_internal.mp_recovery_calls values(sha256(convert_to(nonce,'UTF8')),clock_timestamp()+interval '90 seconds');
 return nonce;
end $$;
revoke all on function pos_internal.issue_mp_recovery_call() from public,anon,authenticated,service_role;
create function public.consume_mp_recovery_call(p_nonce text) returns boolean
 language plpgsql security definer set search_path='' as $$
begin
 if p_nonce is null or p_nonce !~ '^[a-f0-9]{64}$' then return false; end if;
 delete from pos_internal.mp_recovery_calls where digest=sha256(convert_to(p_nonce,'UTF8')) and expires_at>clock_timestamp();
 return found;
end $$;
revoke all on function public.consume_mp_recovery_call(text) from public,anon,authenticated;
grant execute on function public.consume_mp_recovery_call(text) to service_role;
