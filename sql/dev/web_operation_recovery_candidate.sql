-- Durable recovery for non-sale web operations. No historical rows are changed.
create table pos_internal.web_operation_recovery (
 business_id uuid not null, operation_id uuid not null, user_id uuid not null,
 branch_id uuid not null, kind text not null check(kind in ('transfer','sale_return','purchase','supplier_return')),
 scope text not null, args jsonb not null, status text not null default 'pending' check(status in ('pending','committed','rejected')),
 response jsonb, message text, created_at timestamptz not null default now(), acknowledged_at timestamptz,
 primary key(business_id,operation_id), check(acknowledged_at is null or status<>'pending')
);
alter table pos_internal.web_operation_recovery enable row level security;
revoke all on pos_internal.web_operation_recovery from public,anon,authenticated;
create unique index web_operation_recovery_one_open on pos_internal.web_operation_recovery(business_id,user_id,scope) where acknowledged_at is null;

create function pos_internal.web_operation_scope(p_kind text,p_branch_id uuid,p_subject uuid) returns text
language plpgsql stable set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); role_name text;
begin
 select role into role_name from public.profiles where id=auth.uid() and business_id=b;
 if role_name not in ('admin','manager') or (p_kind='transfer' and role_name<>'admin') then
  raise exception using errcode='42501',message='No tienes permisos para esta operación';
 end if;
 case p_kind
 when 'transfer' then return 'transfer:'||p_branch_id::text;
 when 'sale_return' then
  if not exists(select 1 from public.sales where id=p_subject and business_id=b and branch_id=p_branch_id) then
   raise exception using errcode='42501',message='Venta no disponible';
  end if;
  return 'sale_return:'||p_subject::text;
 when 'purchase' then return 'purchase';
 when 'supplier_return' then return 'purchase';
 else raise exception using errcode='22023',message='Tipo de operación inválido';
 end case;
end $$;
revoke all on function pos_internal.web_operation_scope(text,uuid,uuid) from public,anon,authenticated;

create function public.get_pending_pos_operation(p_kind text,p_branch_id uuid,p_subject uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); s text:=pos_internal.web_operation_scope(p_kind,p_branch_id,p_subject); r pos_internal.web_operation_recovery%rowtype;
begin
 select * into r from pos_internal.web_operation_recovery where business_id=b and user_id=auth.uid() and scope=s and acknowledged_at is null;
 if not found then return null; end if;
 perform pos_internal.recovery_scope(r.branch_id);
 return to_jsonb(r)-'business_id'-'user_id'-'scope';
end $$;

create function public.prepare_pos_operation(p_kind text,p_branch_id uuid,p_subject uuid,p_operation_id uuid,p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); s text:=pos_internal.web_operation_scope(p_kind,p_branch_id,p_subject); u uuid:=auth.uid(); r pos_internal.web_operation_recovery%rowtype;
begin
 if p_operation_id is null or jsonb_typeof(p_args) is distinct from 'object' or pg_column_size(p_args)>500000 or jsonb_typeof(p_args->'p_items') is distinct from 'array' then
  raise exception using errcode='22023',message='Solicitud inválida';
 end if;
 if jsonb_array_length(p_args->'p_items')=0 then raise exception using errcode='22023',message='No hay partidas'; end if;
 if (p_kind='transfer' and ((p_args->>'p_transfer_id')::uuid is distinct from p_operation_id or (p_args->>'p_source_branch_id')::uuid is distinct from p_branch_id))
 or (p_kind='sale_return' and ((p_args->>'p_request_id')::uuid is distinct from p_operation_id or (p_args->>'p_sale_id')::uuid is distinct from p_subject))
 or (p_kind in ('purchase','supplier_return') and ((p_args->>'p_client_operation_id')::uuid is distinct from p_operation_id or (p_args->>'p_branch_id')::uuid is distinct from p_branch_id))
 then raise exception using errcode='22023',message='Identificador o sucursal inválidos'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pos-operation:'||b::text||':'||u::text||':'||s,0));
 select * into r from pos_internal.web_operation_recovery where business_id=b and operation_id=p_operation_id;
 if found then
  if r.user_id<>u or r.branch_id<>p_branch_id or r.kind<>p_kind or r.scope<>s or r.args<>p_args then raise exception using errcode='23505',message='Operación con otros datos'; end if;
  return to_jsonb(r)-'business_id'-'user_id'-'scope';
 end if;
 if exists(select 1 from pos_internal.web_operation_recovery where business_id=b and user_id=u and scope=s and acknowledged_at is null) then
  raise exception using errcode='23505',message='Existe una operación por conciliar';
 end if;
 insert into pos_internal.web_operation_recovery(business_id,operation_id,user_id,branch_id,kind,scope,args) values(b,p_operation_id,u,p_branch_id,p_kind,s,p_args) returning * into r;
 return to_jsonb(r)-'business_id'-'user_id'-'scope';
end $$;

create function public.confirm_pos_operation(p_branch_id uuid,p_operation_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); r pos_internal.web_operation_recovery%rowtype; a jsonb; result jsonb; msg text;
begin
 select * into r from pos_internal.web_operation_recovery where business_id=b and branch_id=p_branch_id and operation_id=p_operation_id and user_id=auth.uid() for update;
 if not found then raise exception using errcode='42501',message='Operación no disponible'; end if;
 a:=r.args;
 perform pos_internal.web_operation_scope(r.kind,r.branch_id,case when r.kind='sale_return' then (a->>'p_sale_id')::uuid else null end);
 if r.status='pending' then
  begin
   case r.kind
   when 'transfer' then result:=jsonb_build_object('id',public.send_inventory_transfer(p_operation_id,p_branch_id,(a->>'p_destination_branch_id')::uuid,a->'p_items',a->>'p_note'));
   when 'sale_return' then result:=public.create_sale_return((a->>'p_sale_id')::uuid,a->'p_items',p_operation_id,a->>'p_reason');
   when 'purchase' then result:=public.register_purchase(a->>'p_number',(a->>'p_supplier_id')::uuid,a->>'p_notes',a->'p_items',(a->>'p_cash_session_id')::uuid,p_branch_id,p_operation_id);
   when 'supplier_return' then result:=public.register_purchase_return(a->>'p_number',(a->>'p_purchase_id')::uuid,a->>'p_notes',a->'p_items',(a->>'p_cash_session_id')::uuid,p_branch_id,p_operation_id);
   end case;
   if result is null then raise exception 'Respuesta vacía de operación'; end if;
   if r.kind in ('purchase','supplier_return') and result->>'status'='rejected' then
    update pos_internal.web_operation_recovery set status='rejected',response=result,message=result->>'message' where business_id=b and operation_id=p_operation_id returning * into r;
   else
    update pos_internal.web_operation_recovery set status='committed',response=result where business_id=b and operation_id=p_operation_id returning * into r;
   end if;
  exception when raise_exception or invalid_parameter_value or check_violation or invalid_text_representation or numeric_value_out_of_range then
   get stacked diagnostics msg=MESSAGE_TEXT;
   update pos_internal.web_operation_recovery set status='rejected',message=msg where business_id=b and operation_id=p_operation_id returning * into r;
  end;
 end if;
 return to_jsonb(r)-'business_id'-'user_id'-'scope';
end $$;

create function public.ack_pos_operation(p_branch_id uuid,p_operation_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); r pos_internal.web_operation_recovery%rowtype;
begin
 select * into r from pos_internal.web_operation_recovery where business_id=b and branch_id=p_branch_id and operation_id=p_operation_id and user_id=auth.uid() for update;
 if not found or r.status='pending' then raise exception using errcode='42501',message='Operación no conciliable'; end if;
 perform pos_internal.web_operation_scope(r.kind,r.branch_id,case when r.kind='sale_return' then (r.args->>'p_sale_id')::uuid else null end);
 update pos_internal.web_operation_recovery set acknowledged_at=coalesce(acknowledged_at,now()) where business_id=b and operation_id=p_operation_id;
 return true;
end $$;
revoke all on function public.get_pending_pos_operation(text,uuid,uuid),public.prepare_pos_operation(text,uuid,uuid,uuid,jsonb),public.confirm_pos_operation(uuid,uuid),public.ack_pos_operation(uuid,uuid) from public,anon,authenticated;
grant execute on function public.get_pending_pos_operation(text,uuid,uuid),public.prepare_pos_operation(text,uuid,uuid,uuid,jsonb),public.confirm_pos_operation(uuid,uuid),public.ack_pos_operation(uuid,uuid) to authenticated;

-- Keep the legacy list for checkout's own-operation lookup; a separate page API
-- exposes only metadata and does not alter its contract.
create function public.list_recoverable_web_sales_page(p_branch_id uuid,p_offset integer default 0,p_limit integer default 25,p_search text default null,p_status text default null,p_from timestamptz default null,p_to timestamptz default null,p_cashier text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); u uuid:=auth.uid(); supervisor boolean; rows jsonb; total bigint; pending_total bigint;
begin
 select role in ('admin','manager') into supervisor from public.profiles where id=u and business_id=b;
 if p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 100 or (p_status is not null and p_status not in ('pending','committed','rejected')) then raise exception using errcode='22023',message='Filtros inválidos'; end if;
 select count(*) into pending_total from pos_internal.web_sale_recovery r where r.business_id=b and r.branch_id=p_branch_id and r.acknowledged_at is null and (r.user_id=u or supervisor);
 with filtered as (
  select r.*,p.full_name from pos_internal.web_sale_recovery r left join public.profiles p on p.id=r.user_id and p.business_id=b
  where r.business_id=b and r.branch_id=p_branch_id and r.acknowledged_at is null and (r.user_id=u or supervisor)
  and (p_status is null or r.status=p_status)
  and (p_from is null or r.created_at>=p_from) and (p_to is null or r.created_at<p_to)
  and (coalesce(p_search,'')='' or strpos(lower(coalesce(r.response->>'number','')),lower(p_search))>0 or strpos(r.client_operation_id::text,lower(p_search))>0)
  and (coalesce(p_cashier,'')='' or strpos(lower(coalesce(p.full_name,'')),lower(p_cashier))>0 or strpos(r.user_id::text,lower(p_cashier))>0)
 ), page as (select * from filtered order by created_at desc,client_operation_id desc offset p_offset limit p_limit)
 select (select count(*) from filtered),coalesce((select jsonb_agg(jsonb_build_object('operation_id',client_operation_id,'user_id',user_id,'cashier',full_name,'status',status,'created_at',created_at,'total',args->'p_expected_total','payment_method',args->>'p_payment_method','sale_number',response->>'number','message',message,'own',user_id=u,'args',null) order by created_at desc,client_operation_id desc) from page),'[]'::jsonb) into total,rows;
 return jsonb_build_object('rows',rows,'total',total,'pending_total',pending_total);
end $$;
revoke all on function public.list_recoverable_web_sales_page(uuid,integer,integer,text,text,timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.list_recoverable_web_sales_page(uuid,integer,integer,text,text,timestamptz,timestamptz,text) to authenticated;

-- Supervisors can acknowledge terminal outcomes and reject a demonstrably unpaid
-- pending intent. Never impersonate another cashier or create a new bank payment.
create table pos_internal.web_sale_supervisor_audit (
 business_id uuid not null, operation_id uuid not null, branch_id uuid not null,
 cashier_id uuid not null, supervisor_id uuid not null, action text not null,
 prior_status text not null, reason text not null, payment_evidence text not null,
 created_at timestamptz not null default now(), primary key(business_id,operation_id)
);
alter table pos_internal.web_sale_supervisor_audit enable row level security;
revoke all on pos_internal.web_sale_supervisor_audit from public,anon,authenticated;

create function public.resolve_web_sale_as_supervisor(p_branch_id uuid,p_operation_id uuid,p_action text,p_reason text,p_payment_evidence text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); u uuid:=auth.uid(); r pos_internal.web_sale_recovery%rowtype; old_status text;
begin
 if not exists(select 1 from public.profiles where id=u and business_id=b and role in ('admin','manager')) then raise exception using errcode='42501',message='Permiso de supervisor requerido'; end if;
 if p_action not in ('acknowledge','reject_unpaid') or p_action is null or length(trim(coalesce(p_reason,''))) not between 10 and 1000 or length(trim(coalesce(p_payment_evidence,''))) not between 10 and 1000 then raise exception using errcode='22023',message='Motivo y comprobación del pago obligatorios'; end if;
 select * into r from pos_internal.web_sale_recovery where business_id=b and branch_id=p_branch_id and client_operation_id=p_operation_id for update;
 if not found or r.user_id=u then raise exception using errcode='42501',message='Operación no disponible para conciliación de supervisor'; end if;
 if r.acknowledged_at is not null then
  if exists(select 1 from pos_internal.web_sale_supervisor_audit where business_id=b and operation_id=p_operation_id and supervisor_id=u and action=p_action and reason=trim(p_reason) and payment_evidence=trim(p_payment_evidence)) then return jsonb_build_object('status',r.status,'acknowledged',true); end if;
  raise exception using errcode='23505',message='Operación ya conciliada';
 end if;
 old_status:=r.status;
 if p_action='reject_unpaid' then
  if r.status<>'pending' or exists(select 1 from pos_internal.web_sale_operations where business_id=b and client_operation_id=p_operation_id) or exists(select 1 from public.sales where business_id=b and client_operation_id=p_operation_id) then raise exception 'No se puede rechazar una venta registrada'; end if;
  update pos_internal.web_sale_recovery set status='rejected',message='Supervisor verificó que no se recibió pago',updated_at=now() where business_id=b and client_operation_id=p_operation_id;
  r.status:='rejected';
 elsif r.status='pending' then raise exception 'La venta pendiente debe confirmarse por el cajero original; no se puede conciliar sin resultado';
 end if;
 insert into pos_internal.web_sale_supervisor_audit(business_id,operation_id,branch_id,cashier_id,supervisor_id,action,prior_status,reason,payment_evidence) values(b,p_operation_id,p_branch_id,r.user_id,u,p_action,old_status,trim(p_reason),trim(p_payment_evidence));
 update pos_internal.web_sale_recovery set acknowledged_at=now(),updated_at=now() where business_id=b and client_operation_id=p_operation_id;
 return jsonb_build_object('status',r.status,'acknowledged',true);
end $$;
revoke all on function public.resolve_web_sale_as_supervisor(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.resolve_web_sale_as_supervisor(uuid,uuid,text,text,text) to authenticated;
notify pgrst,'reload schema';
