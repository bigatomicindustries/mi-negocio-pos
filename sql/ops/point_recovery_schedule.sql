-- Install only after the production schema, domain and route have been verified.
begin;
do $$ begin
 if (select system_identifier::text from pg_control_system()) <> '7678069749886157684'
 then raise exception 'Wrong database cluster'; end if;
 if to_regprocedure('public.consume_mp_recovery_call(text)') is null then raise exception 'Missing migration'; end if;
end $$;
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
select cron.schedule('mp-reconcile-v1','*/5 * * * *',$job$
  select net.http_post(
    url:='https://pos.mybusiness.mx/api/mercadopago/reconcile',
    headers:=jsonb_build_object('Content-Type','application/json','x-mp-recovery',pos_internal.issue_mp_recovery_call()),
    body:='{}'::jsonb,timeout_milliseconds:=120000)
  where exists (select from public.pos_point_orders where dispatch_at is not null and reconciled_at is null
    and review_reason is null and next_check_at<=now())
   or exists (select from public.pos_payment_requests where status in ('pending','processing','rejected','paid_unrecorded')
    and preference_id is not null and reconcile_after<=now() and reconcile_failures<10);
$job$);
commit;
-- To pause this scheduler only: select cron.unschedule('mp-reconcile-v1');
