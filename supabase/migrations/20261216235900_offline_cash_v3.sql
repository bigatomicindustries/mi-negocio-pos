-- Additive, opt-in cash journal for a previously authorized v2 terminal.
-- Do not enable until the v3 client and real DEV acceptance tests are ready.
alter table pos_internal.offline_policy add column allow_cash_v3 boolean not null default false;

create table pos_internal.offline_cash_delegations(
 session_id uuid primary key references pos_internal.offline_sessions(id),
 device_id uuid not null,
 enrolled_at timestamptz not null default clock_timestamp(),
 response jsonb not null
);
create table pos_internal.offline_cash_events(
 operation_id uuid primary key,
 session_id uuid not null references pos_internal.offline_cash_delegations(session_id),
 sequence bigint not null check(sequence>0),
 kind text not null check(kind in ('movement','close')),
 captured_at timestamptz not null,
 received_at timestamptz not null default clock_timestamp(),
 request jsonb not null,
 result jsonb not null,
 unique(session_id,sequence)
);
create unique index offline_cash_one_close on pos_internal.offline_cash_events(session_id) where kind='close';
alter table pos_internal.offline_cash_delegations enable row level security;
alter table pos_internal.offline_cash_events enable row level security;
revoke all on pos_internal.offline_cash_delegations,pos_internal.offline_cash_events from public,anon,authenticated,service_role;

-- Legacy clients may still submit v2 sales, but cannot release an enrolled
-- lease via ordinary finish without the cash journal's atomic close.
-- The existing expiry-only emergency path remains available as an incident.
create function pos_internal.guard_offline_cash_finish() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.finished is null and new.finished is not null and not new.emergency
 and exists(select 1 from pos_internal.offline_cash_delegations where session_id=old.id)
 and not exists(select 1 from pos_internal.offline_cash_events where session_id=old.id and kind='close')
 then raise exception 'Finaliza la caja con el protocolo offline v3' using errcode='55000';
 end if;
 return new;
end $$;
revoke all on function pos_internal.guard_offline_cash_finish() from public,anon,authenticated,service_role;
create trigger offline_cash_v3_finish before update of finished on pos_internal.offline_sessions
 for each row execute function pos_internal.guard_offline_cash_finish();

-- A device UUID is correlation, NOT cryptographic proof of device possession.
-- Remote authentication and the original active administrator are mandatory.
create function public.offline_cash_v3(p_branch uuid,p_lease uuid,p_device uuid,p_action text,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 b uuid:=pos_internal.recovery_scope(p_branch); u uuid:=auth.uid();
 s pos_internal.offline_sessions%rowtype; c public.cash_sessions%rowtype;
 d pos_internal.offline_cash_delegations%rowtype; e pos_internal.offline_cash_events%rowtype;
 op uuid; seq bigint; seq_numeric numeric; ts timestamptz; amount numeric; expected numeric;
 sales_manifest jsonb; cash_manifest jsonb; r jsonb; m jsonb; summary jsonb; mt text; concept text;
begin
 if u is null or p_lease is null or p_device is null or p_branch is null
 or p_action is null or p_action not in ('enroll','audit','movement','close')
 or jsonb_typeof(p_data) is distinct from 'object'
 then raise exception 'Solicitud de caja offline inválida' using errcode='22023'; end if;
 if not exists(select 1 from public.profiles where id=u and business_id=b and active and role='admin')
 or not exists(select 1 from public.branches where id=p_branch and business_id=b and active)
 then raise exception 'Caja offline no autorizada' using errcode='42501'; end if;
 -- Read the immutable lease scope, then take locks in the same order as v2.
 select * into s from pos_internal.offline_sessions
 where id=p_lease and actor=u and business_id=b and branch_id=p_branch and opening_request is not null;
 if not found then raise exception 'Autorización de caja incompatible' using errcode='42501'; end if;
 if p_action in ('movement','close') then
   op:=(p_data->>'id')::uuid;
   if op is null then raise exception 'UUID obligatorio' using errcode='22023'; end if;
 end if;
 -- The existing web cash writer takes this lock before its drawer lock.
 if p_action='movement' then
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pos-web-cash:'||b::text||':'||op::text,0));
 end if;
 select * into c from public.cash_sessions where id=s.cash_id and business_id=b and branch_id=p_branch for update;
 if not found then raise exception 'Caja original no encontrada' using errcode='55000'; end if;
 select * into strict s from pos_internal.offline_sessions where id=p_lease for update;
 select * into d from pos_internal.offline_cash_delegations where session_id=p_lease;
 if found then
   if d.device_id is distinct from p_device then raise exception 'Dispositivo incompatible' using errcode='42501'; end if;
 elsif p_action<>'enroll' then
   raise exception 'Autoriza primero la caja v3 en línea' using errcode='42501';
 end if;
 if p_action='enroll' then
   if p_data<>'{}'::jsonb then raise exception 'Solicitud de alta inválida' using errcode='22023'; end if;
   if d.session_id is not null then return d.response; end if;
   if s.finished is not null or c.status<>'open' or clock_timestamp()>=s.expires
   or public.offline_pilot_enabled(p_branch) is not true
   or not exists(select 1 from pos_internal.offline_policy where singleton and allow_cash_v3)
   or exists(select 1 from pos_internal.offline_events where session_id=p_lease)
   then raise exception 'No se permite alta de caja v3' using errcode='55000'; end if;
   summary:=public.get_pos_cash_summary(c.id);
   r:=jsonb_build_object('protocol',3,'lease',p_lease,'device',p_device,'cashId',c.id,
     'userId',u,'businessId',b,'branchId',p_branch,
     'expiresMs',floor(extract(epoch from s.expires)*1000),
     'openingCents',c.opening_amount*100,'expectedCents',(summary->>'expected')::numeric*100);
   insert into pos_internal.offline_cash_delegations(session_id,device_id,response) values(p_lease,p_device,r);
   return r;
 end if;
 -- Return the exact prior acknowledgment even after the drawer is closed.
 if op is not null then
   select * into e from pos_internal.offline_cash_events where operation_id=op;
   if found then
     if e.session_id<>p_lease or e.kind<>p_action or e.request<>p_data
     then raise exception 'UUID de caja con otros datos' using errcode='23505'; end if;
     return e.result;
   end if;
 end if;
 select coalesce(jsonb_agg(operation_id order by (request->>'sequence')::bigint),'[]'::jsonb)
 into sales_manifest from pos_internal.offline_events where session_id=p_lease;
 select coalesce(jsonb_agg(operation_id order by sequence),'[]'::jsonb)
 into cash_manifest from pos_internal.offline_cash_events where session_id=p_lease and kind='movement';
 summary:=public.get_pos_cash_summary(c.id);
 if p_action='audit' then
   if p_data<>'{}'::jsonb then raise exception 'Auditoría inválida' using errcode='22023'; end if;
   return jsonb_build_object('lease',p_lease,'device',p_device,'cashId',c.id,'salesManifest',sales_manifest,
     'cashManifest',cash_manifest,'expectedCents',(summary->>'expected')::numeric*100,
     'finished',s.finished is not null,'emergency',s.emergency,'cashStatus',c.status);
 end if;
 if s.finished is not null or c.status<>'open' then raise exception 'Caja o autorización finalizada' using errcode='55000'; end if;
 if jsonb_typeof(p_data->'sequence') is distinct from 'number'
 or jsonb_typeof(p_data->'createdAt') is distinct from 'string'
 or p_data->'salesManifest' is distinct from sales_manifest
 then raise exception 'Secuencia o manifiesto de ventas incompatible' using errcode='22023'; end if;
 seq_numeric:=(p_data->>'sequence')::numeric;
 if seq_numeric<>trunc(seq_numeric) or seq_numeric<>jsonb_array_length(cash_manifest)+1
 then raise exception 'Secuencia de caja incompleta' using errcode='22023'; end if;
 seq:=seq_numeric::bigint;
 ts:=(p_data->>'createdAt')::timestamptz;
 if ts<date_trunc('milliseconds',d.enrolled_at) or ts>=s.expires or ts>clock_timestamp()+interval '1 minute'
 or exists(select 1 from pos_internal.offline_cash_events where session_id=p_lease and captured_at>ts)
 then raise exception 'Fecha de captura fuera de autorización' using errcode='22023'; end if;
 if exists(select 1 from pos_internal.offline_events where operation_id=op)
 or exists(select 1 from public.sales where business_id=b and client_operation_id=op)
 or exists(select 1 from public.cash_movements where business_id=b and reference_id=op)
 then raise exception 'UUID ya utilizado' using errcode='23505'; end if;

 if p_action='movement' then
   if p_data - array['id','sequence','createdAt','salesManifest','movementType','amountCents','concept']<>'{}'::jsonb
   or jsonb_typeof(p_data->'amountCents') is distinct from 'number'
   or jsonb_typeof(p_data->'concept') is distinct from 'string'
   then raise exception 'Movimiento inválido' using errcode='22023'; end if;
   amount:=(p_data->>'amountCents')::numeric;
   mt:=p_data->>'movementType'; concept:=btrim(p_data->>'concept');
   if amount<>trunc(amount) or amount<=0 or amount>=100000000000
   or mt is null or mt not in ('income','expense') or concept is null or concept='' or length(concept)>500
   then raise exception 'Movimiento inválido' using errcode='22023'; end if;
   m:=public.register_web_cash_movement(c.id,mt,amount/100,concept,op);
   if (m->>'cash_session_id')::uuid is distinct from c.id
   or (m->>'user_id')::uuid is distinct from u or (m->>'reference_id')::uuid is distinct from op
   or (m->>'amount')::numeric*100 is distinct from amount or m->>'movement_type' is distinct from mt
   then raise exception 'Acuse de movimiento incompatible'; end if;
   r:=jsonb_build_object('status','synced','operation',op,'lease',p_lease,'device',p_device,'sequence',seq,
     'cashId',c.id,'movementId',m->>'id','amountCents',amount);
 else
   if p_data - array['id','sequence','createdAt','salesManifest','cashManifest','countedCents','expectedCents','confirmSharedDrawer']<>'{}'::jsonb
   or jsonb_typeof(p_data->'countedCents') is distinct from 'number'
   or jsonb_typeof(p_data->'expectedCents') is distinct from 'number'
   or p_data->'cashManifest' is distinct from cash_manifest
   or p_data->'confirmSharedDrawer' is distinct from 'true'::jsonb
   then raise exception 'Manifiesto de caja o confirmación incompletos' using errcode='22023'; end if;
   amount:=(p_data->>'countedCents')::numeric;
   expected:=(p_data->>'expectedCents')::numeric;
   if amount<>trunc(amount) or amount<0 or amount>=100000000000
   or expected is distinct from (summary->>'expected')::numeric*100
   then raise exception 'El arqueo cambió. Revisa el efectivo central antes de cerrar' using errcode='55000'; end if;
   if exists(select 1 from pos_internal.web_sale_recovery where business_id=b and branch_id=p_branch and acknowledged_at is null)
   or exists(select 1 from public.pos_point_orders where business_id=b and branch_id=p_branch and cash_session_id=c.id and outcome is null)
   or exists(select 1 from public.pos_payment_requests where business_id=b and branch_id=p_branch and
     (status in ('creating','pending','processing','paid_unrecorded','review','disputed')
      or (status='approved' and sale_id is null) or (refund_requested_at is not null and refund_confirmed_at is null)))
   then raise exception 'Existen cobros externos o web pendientes de revisión' using errcode='55000'; end if;
   -- The marker, release and central close are one PostgreSQL transaction.
   insert into pos_internal.offline_cash_events(operation_id,session_id,sequence,kind,captured_at,request,result)
   values(op,p_lease,seq,'close',ts,p_data,'{}');
   m:=public.offline_pos_v1(p_branch,'finish',p_lease,jsonb_build_object('manifest',sales_manifest));
   if m->'finished' is distinct from 'true'::jsonb then raise exception 'Reserva no finalizada'; end if;
   c:=public.close_cash_session(c.id,amount/100);
   if c.status is distinct from 'closed' or c.expected_amount*100 is distinct from expected
   or c.closing_amount*100 is distinct from amount then raise exception 'Cierre inconsistente'; end if;
   r:=jsonb_build_object('status','closed','operation',op,'lease',p_lease,'device',p_device,'sequence',seq,
     'cashId',c.id,'countedCents',amount,'expectedCents',expected,'differenceCents',c.difference*100);
   update pos_internal.offline_cash_events set result=r where operation_id=op;
   return r;
 end if;
 insert into pos_internal.offline_cash_events(operation_id,session_id,sequence,kind,captured_at,request,result)
 values(op,p_lease,seq,p_action,ts,p_data,r);
 return r;
end $$;
revoke all on function public.offline_cash_v3(uuid,uuid,uuid,text,jsonb) from public,anon,service_role;
grant execute on function public.offline_cash_v3(uuid,uuid,uuid,text,jsonb) to authenticated;
