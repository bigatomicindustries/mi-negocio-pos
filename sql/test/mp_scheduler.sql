begin;
set local plpgsql.check_asserts=on;
do $test$
declare ticket text;
begin
 assert not has_function_privilege('authenticated','public.consume_mp_recovery_call(text)','execute');
 assert not has_function_privilege('anon','pos_internal.issue_mp_recovery_call()','execute');
 assert not has_function_privilege('service_role','pos_internal.issue_mp_recovery_call()','execute');
 ticket:=pos_internal.issue_mp_recovery_call();
 assert not public.consume_mp_recovery_call(repeat('0',64));
 assert public.consume_mp_recovery_call(ticket);
 assert not public.consume_mp_recovery_call(ticket);
 ticket:=pos_internal.issue_mp_recovery_call();
 update pos_internal.mp_recovery_calls set expires_at=clock_timestamp()-interval '1 minute'
   where digest=sha256(convert_to(ticket,'UTF8'));
 assert not public.consume_mp_recovery_call(ticket);
end $test$;
select 'Scheduler authentication passed' as result;
rollback;
