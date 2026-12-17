-- Experimental signed v3. Existing v1/v2 and unsigned v3 leases retain their contracts.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
alter table pos_internal.offline_policy add column allow_device_v3 boolean not null default false;

create table pos_internal.offline_device_v3(
 lease uuid primary key references pos_internal.offline_sessions(id),
 device uuid not null,
 key_bytes bytea not null check(octet_length(key_bytes)=32),
 request jsonb not null,
 response jsonb not null,
 activation jsonb,
 activation_result jsonb
);
alter table pos_internal.offline_device_v3 enable row level security;
revoke all on pos_internal.offline_device_v3 from public,anon,authenticated,service_role;

-- A private, transaction-scoped marker allows only the signed writer to post
-- against the delegated drawer. No client-settable GUC or service key.
create table pos_internal.offline_device_write_context(
 lease uuid primary key references pos_internal.offline_device_v3(lease),
 transaction_id bigint not null
);
alter table pos_internal.offline_device_write_context enable row level security;
revoke all on pos_internal.offline_device_write_context from public,anon,authenticated,service_role;

create function pos_internal.guard_delegated_drawer_write() returns trigger
language plpgsql security definer set search_path='' as $guard$
declare old_cash uuid; new_cash uuid;
begin
 if tg_op<>'INSERT' then old_cash:=old.cash_session_id; end if;
 if tg_op<>'DELETE' then new_cash:=new.cash_session_id; end if;
 if exists(select 1 from pos_internal.offline_sessions s
   join pos_internal.offline_device_v3 d on d.lease=s.id
   where s.finished is null and s.cash_id in (old_cash,new_cash)
   and not exists(select 1 from pos_internal.offline_device_write_context w
     where w.lease=s.id and w.transaction_id=pg_catalog.txid_current()))
 then raise exception 'Caja reservada para terminal firmada. Concilia primero.' using errcode='55000'; end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $guard$;
revoke all on function pos_internal.guard_delegated_drawer_write() from public,anon,authenticated,service_role;
create trigger offline_device_sales_guard before insert or update or delete on public.sales
 for each row execute function pos_internal.guard_delegated_drawer_write();
create trigger offline_device_movements_guard before insert or update or delete on public.cash_movements
 for each row execute function pos_internal.guard_delegated_drawer_write();

-- New external payment intents and advance preparation share the branch lock.
-- Do not block updates of existing external payments: late notifications must
-- remain observable and will be caught by the closing reconciliation checks.
create function pos_internal.guard_delegated_payment_intent() returns trigger
language plpgsql security definer set search_path='' as $guard$
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('offline-device-prepare:'||new.branch_id::text,0));
 if exists(select 1 from pos_internal.offline_sessions s
   join pos_internal.offline_device_v3 d on d.lease=s.id
   where s.finished is null and s.business_id=new.business_id and s.branch_id=new.branch_id)
 then raise exception 'Sucursal reservada para terminal firmada; no inicies otro cobro.' using errcode='55000'; end if;
 return new;
end $guard$;
revoke all on function pos_internal.guard_delegated_payment_intent() from public,anon,authenticated,service_role;
create trigger offline_device_payment_guard before insert on public.pos_payment_requests
 for each row execute function pos_internal.guard_delegated_payment_intent();
create trigger offline_device_point_guard before insert on public.pos_point_orders
 for each row execute function pos_internal.guard_delegated_payment_intent();

-- The old writers remain private; public compatibility wrappers reject attempts
-- to bypass signatures on the new class of leases.
alter function public.offline_pos_v1(uuid,text,uuid,jsonb) set schema pos_internal;
alter function public.offline_cash_v3(uuid,uuid,uuid,text,jsonb) set schema pos_internal;
revoke all on function pos_internal.offline_pos_v1(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
revoke all on function pos_internal.offline_cash_v3(uuid,uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;

create function public.offline_pos_v1(p_branch uuid,p_action text,p_session uuid,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_action in ('sale','refund','finish') and exists(
   select 1 from pos_internal.offline_device_v3 where lease=p_session)
 then raise exception 'Se requiere protocolo firmado de terminal' using errcode='42501'; end if;
 return pos_internal.offline_pos_v1(p_branch,p_action,p_session,p_data);
end $$;
revoke all on function public.offline_pos_v1(uuid,text,uuid,jsonb) from public,anon,service_role;
grant execute on function public.offline_pos_v1(uuid,text,uuid,jsonb) to authenticated;

-- The private cash writer must invoke the private v2 finish, not the wrapper.
do $$
declare body text;
begin
 body:=pg_get_functiondef('pos_internal.offline_cash_v3(uuid,uuid,uuid,text,jsonb)'::regprocedure);
 if position('public.offline_pos_v1(p_branch,' in body)=0 then raise exception 'Revisar dependencia de cierre v3'; end if;
 execute replace(body,'public.offline_pos_v1(p_branch,','pos_internal.offline_pos_v1(p_branch,');
end $$;

create function public.offline_cash_v3(p_branch uuid,p_lease uuid,p_device uuid,p_action text,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from pos_internal.offline_device_v3 where lease=p_lease)
 then raise exception 'Se requiere protocolo firmado de terminal' using errcode='42501'; end if;
 return pos_internal.offline_cash_v3(p_branch,p_lease,p_device,p_action,p_data);
end $$;
revoke all on function public.offline_cash_v3(uuid,uuid,uuid,text,jsonb) from public,anon,service_role;
grant execute on function public.offline_cash_v3(uuid,uuid,uuid,text,jsonb) to authenticated;

-- Pre-opening reserves a central drawer with a predetermined fund while online.
-- The local activation is not a second central opening. All three writes
-- (drawer, lease, device delegation) commit or roll back together.
create function public.offline_device_prepare(p_branch uuid,p_lease uuid,p_device uuid,p_cash uuid,p_fund_cents bigint,p_limit integer,p_key_hex text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 b uuid:=pos_internal.recovery_scope(p_branch); u uuid:=auth.uid();
 d pos_internal.offline_device_v3%rowtype; s pos_internal.offline_sessions%rowtype;
 c public.cash_sessions%rowtype; k bytea; req jsonb; r jsonb; cash_result jsonb;
begin
 if u is null or p_lease is null or p_device is null or p_cash is null
 or p_fund_cents is null or p_fund_cents<0 or p_fund_cents>=100000000000
 or p_limit is null or p_limit not between 1 and 100
 or p_key_hex is null or p_key_hex!~'^[0-9a-f]{64}$'
 then raise exception 'Preparación inválida' using errcode='22023'; end if;
 if not exists(select 1 from public.profiles where id=u and active and business_id=b and role='admin')
 then raise exception 'Administrador requerido' using errcode='42501'; end if;
 k:=decode(p_key_hex,'hex');
 req:=jsonb_build_object('branch',p_branch,'cash',p_cash,'device',p_device,'fundCents',p_fund_cents,'limit',p_limit);
 -- serialize preparations for the same branch, then the central drawer.
 perform pg_advisory_xact_lock(hashtextextended('offline-device-prepare:'||p_branch::text,0));
 select * into d from pos_internal.offline_device_v3 where lease=p_lease;
 if found then
   select * into strict s from pos_internal.offline_sessions where id=p_lease;
   if s.actor<>u or s.business_id<>b or s.branch_id<>p_branch or d.request<>req or d.key_bytes<>k
   then raise exception 'Preparación incompatible' using errcode='42501'; end if;
   if s.finished is not null or d.activation is not null or exists(select 1 from pos_internal.offline_events where session_id=p_lease)
   then raise exception 'La terminal ya fue utilizada; recupera su bóveda' using errcode='55000'; end if;
   return d.response;
 end if;
 if public.offline_pilot_enabled(p_branch) is not true
 or not exists(select 1 from pos_internal.offline_policy where singleton and allow_cash_v3 and allow_device_v3)
 then raise exception 'Preparación firmada deshabilitada' using errcode='55000'; end if;
 if exists(select 1 from public.cash_sessions where branch_id=p_branch and business_id=b and status='open')
 or exists(select 1 from public.cash_sessions where id=p_cash)
 or exists(select 1 from pos_internal.offline_sessions where id=p_lease or (branch_id=p_branch and finished is null))
 then raise exception 'Ya existe una caja o reserva; no se puede delegar otra' using errcode='55000'; end if;
 if exists(select 1 from pos_internal.web_sale_recovery where business_id=b and branch_id=p_branch and acknowledged_at is null)
 or exists(select 1 from public.pos_point_orders where business_id=b and branch_id=p_branch and outcome is null)
 or exists(select 1 from public.pos_payment_requests where business_id=b and branch_id=p_branch and
   (status in ('creating','pending','processing','paid_unrecorded','review','disputed') or (status='approved' and sale_id is null)
    or (refund_requested_at is not null and refund_confirmed_at is null)))
 then raise exception 'Concilia cobros anteriores' using errcode='55000'; end if;
 c:=public.sync_offline_cash_session_open(p_cash,p_branch,p_fund_cents::numeric/100,clock_timestamp());
 if c.id is distinct from p_cash or c.opened_by is distinct from u or c.status is distinct from 'open'
 then raise exception 'Apertura de caja incompatible'; end if;
 r:=pos_internal.offline_pos_v1(p_branch,'open',p_lease,jsonb_build_object('cash',p_cash,'protocol',2,'limit',p_limit));
 cash_result:=pos_internal.offline_cash_v3(p_branch,p_lease,p_device,'enroll','{}');
 r:=r||jsonb_build_object('cashV3',cash_result,'fundCents',p_fund_cents);
 insert into pos_internal.offline_device_v3(lease,device,key_bytes,request,response) values(p_lease,p_device,k,req,r);
 return r;
end $$;
revoke all on function public.offline_device_prepare(uuid,uuid,uuid,uuid,bigint,integer,text) from public,anon,service_role;
grant execute on function public.offline_device_prepare(uuid,uuid,uuid,uuid,bigint,integer,text) to authenticated;

-- Exact UTF-8 wire text is MACed; parse only AFTER verification. Domain
-- separation includes the lease, device and action. No timestamp freshness
-- requirement at upload: idempotency + original capture authorization apply.
create function public.offline_device_submit(p_branch uuid,p_lease uuid,p_device uuid,p_action text,p_wire text,p_mac text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 b uuid:=pos_internal.recovery_scope(p_branch); u uuid:=auth.uid();
 d pos_internal.offline_device_v3%rowtype; s pos_internal.offline_sessions%rowtype;
 c public.cash_sessions%rowtype; payload jsonb; r jsonb; ts timestamptz; mac bytea;
begin
 if u is null or p_action is null or p_action not in ('activate','sale','movement','audit','close')
 or p_wire is null or octet_length(p_wire)>1048576 or p_mac is null or p_mac!~'^[0-9a-f]{64}$'
 then raise exception 'Solicitud firmada inválida' using errcode='22023'; end if;
 select * into s from pos_internal.offline_sessions where id=p_lease and actor=u and business_id=b and branch_id=p_branch;
 if not found then raise exception 'Autorización incompatible' using errcode='42501'; end if;
 if not exists(select 1 from public.profiles where id=u and active and business_id=b and role='admin')
 then raise exception 'Administrador requerido' using errcode='42501'; end if;
 -- Verify signature before locking financial rows. Device fields are immutable.
 select * into d from pos_internal.offline_device_v3 where lease=p_lease;
 if not found or d.device is distinct from p_device then raise exception 'Dispositivo incompatible' using errcode='42501'; end if;
 mac:=extensions.hmac(convert_to('mi-negocio-v3:'||p_lease::text||':'||p_device::text||':'||p_action||':'||p_wire,'UTF8'),d.key_bytes,'sha256');
 if mac is distinct from decode(p_mac,'hex') then raise exception 'Firma inválida' using errcode='42501'; end if;
 if p_action='movement' then
   perform pg_advisory_xact_lock(hashtextextended('pos-web-cash:'||b::text||':'||(p_wire::jsonb->>'id')::uuid::text,0));
 end if;
 select * into c from public.cash_sessions where id=s.cash_id and business_id=b and branch_id=p_branch for update;
 if not found then raise exception 'Caja no encontrada'; end if;
 select * into strict s from pos_internal.offline_sessions where id=p_lease for update;
 select * into d from pos_internal.offline_device_v3 where lease=p_lease for update;
 if not found or d.device is distinct from p_device then raise exception 'Dispositivo incompatible' using errcode='42501'; end if;
 mac:=extensions.hmac(convert_to('mi-negocio-v3:'||p_lease::text||':'||p_device::text||':'||p_action||':'||p_wire,'UTF8'),d.key_bytes,'sha256');
 if mac is distinct from decode(p_mac,'hex') then raise exception 'Firma inválida' using errcode='42501'; end if;
 payload:=p_wire::jsonb;
 if jsonb_typeof(payload) is distinct from 'object' then raise exception 'Payload inválido' using errcode='22023'; end if;
 if p_action='activate' then
   if d.activation is not null then
     if d.activation<>payload then raise exception 'Activación incompatible' using errcode='23505'; end if;
     return d.activation_result;
   end if;
   ts:=(payload->>'createdAt')::timestamptz;
   if s.finished is not null or c.status<>'open' or ts is null or ts<date_trunc('milliseconds',s.started)
   or ts>=s.expires or ts>clock_timestamp()+interval '1 minute'
   or payload-'createdAt'-'fundCents'<>'{}'::jsonb
   or payload->'fundCents' is distinct from d.request->'fundCents'
   then raise exception 'Activación fuera de autorización' using errcode='22023'; end if;
   r:=jsonb_build_object('status','activated','lease',p_lease,'device',p_device,'cashId',c.id);
   update pos_internal.offline_device_v3 set activation=payload,activation_result=r where lease=p_lease;
   return r;
 end if;
 if d.activation is null and p_action<>'audit' then raise exception 'Activa primero la caja' using errcode='55000'; end if;
 if p_action='sale' then
   -- The v2 writer owns sale validation and idempotence.
   if (payload->>'createdAt')::timestamptz < (d.activation->>'createdAt')::timestamptz
   then raise exception 'Venta anterior a apertura' using errcode='22023'; end if;
   insert into pos_internal.offline_device_write_context values(p_lease,pg_catalog.txid_current());
   r:=pos_internal.offline_pos_v1(p_branch,'sale',p_lease,payload);
   delete from pos_internal.offline_device_write_context where lease=p_lease;
   return r;
 end if;
 if p_action in ('movement','close') and (payload->>'createdAt')::timestamptz < (d.activation->>'createdAt')::timestamptz
 then raise exception 'Movimiento anterior a apertura' using errcode='22023'; end if;
 if p_action='audit' then return pos_internal.offline_cash_v3(p_branch,p_lease,p_device,p_action,payload); end if;
 insert into pos_internal.offline_device_write_context values(p_lease,pg_catalog.txid_current());
 r:=pos_internal.offline_cash_v3(p_branch,p_lease,p_device,p_action,payload);
 delete from pos_internal.offline_device_write_context where lease=p_lease;
 return r;
end $$;
revoke all on function public.offline_device_submit(uuid,uuid,uuid,text,text,text) from public,anon,service_role;
grant execute on function public.offline_device_submit(uuid,uuid,uuid,text,text,text) to authenticated;
