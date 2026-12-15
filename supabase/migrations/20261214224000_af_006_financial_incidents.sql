-- AF-006. Track financial incidents without rewriting historical cash or charging again.
alter table pos_internal.web_sale_recovery add column original_cash_session_id uuid;
create function pos_internal.bind_recovery_shift() returns trigger language plpgsql security definer set search_path='' as $$
begin
 select c.id into new.original_cash_session_id from public.cash_sessions c
 where c.business_id=new.business_id and c.branch_id=new.branch_id and c.status='open'
 order by c.opened_at desc,c.id limit 1 for share;
 return new;
end $$;
create trigger af006_bind_shift before insert on pos_internal.web_sale_recovery for each row execute function pos_internal.bind_recovery_shift();
-- Common ledger insertion also covers the legacy UUID RPC and supervisor recovery.
create function pos_internal.guard_recovery_shift() returns trigger language plpgsql security definer set search_path='' as $$
declare j pos_internal.web_sale_recovery; original uuid; actual uuid; opened timestamptz;
begin
 select * into j from pos_internal.web_sale_recovery where business_id=new.business_id and client_operation_id=new.client_operation_id;
 if not found then return new;end if;
 actual:=(new.response->>'cash_session_id')::uuid;
 original:=j.original_cash_session_id;
 if original is null then
  select c.id into original from public.cash_sessions c where c.business_id=j.business_id and c.branch_id=j.branch_id
   and c.opened_at<=j.created_at and (c.closed_at is null or c.closed_at>=j.created_at)
   order by c.opened_at desc,c.id limit 1;
 end if;
 if original is null or actual is distinct from original or not exists(select 1 from public.cash_sessions c where c.id=original and c.business_id=j.business_id and c.branch_id=j.branch_id and c.status='open') then
  raise exception 'El turno original no está abierto. Revisa la incidencia financiera; no registres el pago en otra caja.' using errcode='42501';
 end if;
 return new;
end $$;
create trigger af006_guard_shift before insert on pos_internal.web_sale_operations for each row execute function pos_internal.guard_recovery_shift();
create table pos_internal.financial_incidents(
 business_id uuid not null, operation_id uuid not null, branch_id uuid not null,
 responsible_id uuid not null, status text not null default 'review' check(status in ('review','resolved')),
 resolution text check(resolution in ('unpaid','refunded','recorded','provider_resolved')),
 revision integer not null default 1, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 resolved_at timestamptz, resolved_by uuid,
 primary key(business_id,operation_id),
 check((status='resolved')=(resolved_at is not null and resolved_by is not null and resolution is not null))
);
alter table pos_internal.financial_incidents enable row level security;
revoke all on pos_internal.financial_incidents from public,anon,authenticated;
create table pos_internal.financial_incident_events(
 business_id uuid not null, operation_id uuid not null, revision integer not null, actor uuid not null, responsible_id uuid not null,
 action text not null, reason text not null check(length(reason) between 10 and 1000),
 evidence text not null check(length(evidence) between 10 and 1000),
 source_snapshot jsonb not null, created_at timestamptz not null default now(),
 primary key(business_id,operation_id,revision),
 foreign key(business_id,operation_id) references pos_internal.financial_incidents(business_id,operation_id)
);
alter table pos_internal.financial_incident_events enable row level security;
revoke all on pos_internal.financial_incident_events from public,anon,authenticated;
-- Dynamic detection: existing journal rows need no mutation or speculative backfill.
create view pos_internal.financial_incident_sources as
select j.business_id,j.branch_id,j.client_operation_id operation_id,j.user_id cashier_id,j.created_at,
 coalesce(p.amount,(j.args->>'p_expected_total')::numeric,0) amount,j.args->>'p_payment_method' method,
 j.status journal_status,j.acknowledged_at,j.message,
 coalesce(p.cash_session_id,j.original_cash_session_id,old_shift.id) cash_session_id,
 c.status cash_status,c.closed_at,
 (p.operation_id is not null or j.args->>'p_point'='true') is_point,
 p.outcome point_outcome,p.review_reason,p.order_id,p.payment_id,p.reconciled_at,p.refund_seen_at,
 s.id sale_id,s.number sale_number,
 (j.acknowledged_at is null and c.status='closed' or p.operation_id is not null and p.reconciled_at is null and (c.status='closed' or p.review_reason is not null or p.refund_seen_at is not null)) eligible
from pos_internal.web_sale_recovery j
left join public.pos_point_orders p on p.business_id=j.business_id and p.branch_id=j.branch_id and p.operation_id=j.client_operation_id
left join lateral (select x.id from public.cash_sessions x where x.business_id=j.business_id and x.branch_id=j.branch_id and x.opened_at<=j.created_at and (x.closed_at is null or x.closed_at>=j.created_at) order by x.opened_at desc,x.id limit 1) old_shift on j.original_cash_session_id is null and p.cash_session_id is null
left join public.cash_sessions c on c.id=coalesce(p.cash_session_id,j.original_cash_session_id,old_shift.id) and c.business_id=j.business_id and c.branch_id=j.branch_id
left join public.sales s on s.business_id=j.business_id and s.branch_id=j.branch_id and s.client_operation_id=j.client_operation_id;
revoke all on pos_internal.financial_incident_sources from public,anon,authenticated;
create function pos_internal.incident_scope(br uuid) returns uuid language plpgsql stable set search_path='' as $$
declare b uuid:=public.current_business_id();
begin
 if auth.uid() is null or b is null or public.is_active_user() is not true or public.has_role(array['admin','manager']) is not true or public.has_branch_history_access(br) is not true then raise exception 'Sin permiso para incidencias financieras' using errcode='42501';end if;
 return b;
end $$;
create function pos_internal.incident_actions(s pos_internal.financial_incident_sources) returns jsonb language sql stable set search_path='' as $$
select case
 when s.is_point then case when s.reconciled_at is not null and s.acknowledged_at is not null and s.journal_status<>'pending' then '["provider_resolved"]'::jsonb else '[]'::jsonb end
 when s.sale_id is not null and s.journal_status='committed' then '["recorded"]'::jsonb
 when s.sale_id is null and s.journal_status in ('pending','rejected') and s.cash_status='closed' then '["unpaid","refunded"]'::jsonb
 else '[]'::jsonb end
$$;
create function public.list_financial_incidents(p_branch uuid,p_status text default 'open',p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare b uuid:=pos_internal.incident_scope(p_branch); result jsonb;
begin
 if p_status is null or p_status not in ('open','resolved','all') or p_offset is null or p_offset<0 then raise exception 'Filtro inválido';end if;
 with filtered as materialized (
 select s.*,coalesce(i.status,'open') incident_status,coalesce(i.revision,0) revision,i.responsible_id,r.full_name responsible,i.resolution,i.resolved_at,c.full_name cashier,
 case when i.status='resolved' then '[]'::jsonb else pos_internal.incident_actions(s) end allowed_resolutions
 from pos_internal.financial_incident_sources s
 left join pos_internal.financial_incidents i using(business_id,operation_id)
 left join public.profiles r on r.id=i.responsible_id and r.business_id=b
 left join public.profiles c on c.id=s.cashier_id and c.business_id=b
 where s.business_id=b and s.branch_id=p_branch and (s.eligible or i.operation_id is not null)
 and (p_status='all' or (p_status='resolved' and i.status='resolved') or (p_status='open' and i.status is distinct from 'resolved'))
 ), page as (select * from filtered order by created_at,operation_id offset p_offset limit 25)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(x)-'business_id' order by x.created_at,x.operation_id) from page x),'[]'::jsonb),'total',(select count(*) from filtered),'amount',(select coalesce(sum(amount),0) from filtered),'responsibles',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name) order by p.full_name,p.id) from public.profiles p join public.profile_branches pb on pb.profile_id=p.id and pb.business_id=b and pb.branch_id=p_branch where p.business_id=b and p.active and p.role in ('admin','manager')),'[]'::jsonb)) into result;
 return result;
end $$;
create function public.get_financial_incident_events(p_branch uuid,p_operation uuid,p_offset integer default 0) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare b uuid:=pos_internal.incident_scope(p_branch);
begin
 if p_offset is null or p_offset<0 then raise exception 'Filtro inválido';end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.revision desc) from (select e.revision,e.actor,p.full_name actor_name,e.responsible_id,e.action,e.reason,e.evidence,e.source_snapshot,e.created_at from pos_internal.financial_incident_events e join pos_internal.financial_incidents i using(business_id,operation_id) left join public.profiles p on p.id=e.actor and p.business_id=b where e.business_id=b and i.branch_id=p_branch and e.operation_id=p_operation order by e.revision desc offset p_offset limit 51) x),'[]'::jsonb);
end $$;
create function public.update_financial_incident(p_branch uuid,p_operation uuid,p_revision integer,p_action text,p_responsible uuid,p_reason text,p_evidence text) returns jsonb language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.incident_scope(p_branch); u uuid:=auth.uid(); j pos_internal.web_sale_recovery; s pos_internal.financial_incident_sources; i pos_internal.financial_incidents; next_rev integer; assignee uuid;
begin
 if p_action is null or p_action not in ('assign','note','unpaid','refunded','recorded','provider_resolved') or p_revision is null or length(btrim(coalesce(p_reason,''))) not between 10 and 1000 or length(btrim(coalesce(p_evidence,''))) not between 10 and 1000 then raise exception 'Motivo y evidencia obligatorios (10 a 1000 caracteres)' using errcode='22023';end if;
 select * into j from pos_internal.web_sale_recovery where business_id=b and branch_id=p_branch and client_operation_id=p_operation for update;
 if not found then raise exception 'Operación no disponible' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('web-sale:'||b::text||':'||p_operation::text,0));
 select * into s from pos_internal.financial_incident_sources where business_id=b and branch_id=p_branch and operation_id=p_operation;
 select * into i from pos_internal.financial_incidents where business_id=b and operation_id=p_operation for update;
 if i.operation_id is null and not coalesce(s.eligible,false) then raise exception 'No existe una incidencia abierta';end if;
 if i.status='resolved' or coalesce(i.revision,0)<>p_revision then raise exception 'La incidencia cambió o ya fue resuelta. Actualiza antes de continuar' using errcode='40001';end if;
 assignee:=case when p_action='assign' then p_responsible else coalesce(i.responsible_id,u) end;
 if not exists(select 1 from public.profiles p join public.profile_branches pb on pb.profile_id=p.id and pb.branch_id=p_branch and pb.business_id=b where p.id=assignee and p.business_id=b and p.active and p.role in ('admin','manager')) then raise exception 'Responsable no autorizado' using errcode='42501';end if;
 if p_action not in ('assign','note') then
  if not (pos_internal.incident_actions(s) ? p_action) then raise exception 'Resolución no permitida por el estado del pago' using errcode='42501';end if;
  if p_action in ('unpaid','refunded') then
   if exists(select 1 from pos_internal.web_sale_operations where business_id=b and client_operation_id=p_operation) or exists(select 1 from public.sales where business_id=b and client_operation_id=p_operation) then raise exception 'Existe una venta registrada' using errcode='42501';end if;
   update pos_internal.web_sale_recovery set status='rejected',message=case when p_action='unpaid' then 'Incidencia: pago no recibido, verificado manualmente' else 'Incidencia: devolución externa documentada; no se registró venta' end,acknowledged_at=coalesce(acknowledged_at,now()),updated_at=now() where business_id=b and client_operation_id=p_operation;
  elsif p_action='recorded' then
   update pos_internal.web_sale_recovery set acknowledged_at=coalesce(acknowledged_at,now()),updated_at=now() where business_id=b and client_operation_id=p_operation and status='committed';
  end if;
 end if;
 next_rev:=coalesce(i.revision,0)+1;
 insert into pos_internal.financial_incidents(business_id,operation_id,branch_id,responsible_id,status,resolution,revision,resolved_at,resolved_by)
 values(b,p_operation,p_branch,assignee,case when p_action in ('assign','note') then 'review' else 'resolved' end,case when p_action in ('assign','note') then null else p_action end,next_rev,case when p_action in ('assign','note') then null else now() end,case when p_action in ('assign','note') then null else u end)
 on conflict(business_id,operation_id) do update set responsible_id=excluded.responsible_id,status=excluded.status,resolution=excluded.resolution,revision=excluded.revision,resolved_at=excluded.resolved_at,resolved_by=excluded.resolved_by,updated_at=now();
 insert into pos_internal.financial_incident_events(business_id,operation_id,revision,actor,responsible_id,action,reason,evidence,source_snapshot)
 values(b,p_operation,next_rev,u,assignee,p_action,btrim(p_reason),btrim(p_evidence),to_jsonb(s)-'business_id');
 return jsonb_build_object('revision',next_rev,'status',case when p_action in ('assign','note') then 'review' else 'resolved' end);
end $$;
revoke all on function pos_internal.bind_recovery_shift(),pos_internal.guard_recovery_shift(),pos_internal.incident_scope(uuid),pos_internal.incident_actions(pos_internal.financial_incident_sources) from public,anon,authenticated;
revoke all on function public.list_financial_incidents(uuid,text,integer),public.get_financial_incident_events(uuid,uuid,integer),public.update_financial_incident(uuid,uuid,integer,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.list_financial_incidents(uuid,text,integer),public.get_financial_incident_events(uuid,uuid,integer),public.update_financial_incident(uuid,uuid,integer,text,uuid,text,text) to authenticated;
notify pgrst,'reload schema';