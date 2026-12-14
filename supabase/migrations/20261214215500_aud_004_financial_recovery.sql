-- AUD-004: financial entries use the same persistent journal as purchases and returns.
-- Historical rows and financial amounts are not modified.
alter table pos_internal.web_operation_recovery drop constraint web_operation_recovery_kind_check;
alter table pos_internal.web_operation_recovery add constraint web_operation_recovery_kind_check check(kind in ('transfer','sale_return','purchase','supplier_return','result_entry'));
CREATE OR REPLACE FUNCTION pos_internal.web_operation_scope(p_kind text, p_branch_id uuid, p_subject uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare b uuid; role_name text;
begin
 if p_kind='result_entry' then
  b:=pos_internal.result_scope(p_branch_id);
  if p_subject is not null then raise exception using errcode='22023',message='El registro financiero no admite asunto'; end if;
  return 'result_entry:'||p_branch_id::text;
 end if;
 b:=pos_internal.recovery_scope(p_branch_id);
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
end $function$;

CREATE OR REPLACE FUNCTION public.get_pending_pos_operation(p_kind text, p_branch_id uuid, p_subject uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b uuid:=case when p_kind='result_entry' then pos_internal.result_scope(p_branch_id) else pos_internal.recovery_scope(p_branch_id) end; s text:=pos_internal.web_operation_scope(p_kind,p_branch_id,p_subject); r pos_internal.web_operation_recovery%rowtype;
begin
 select * into r from pos_internal.web_operation_recovery where business_id=b and user_id=auth.uid() and scope=s and acknowledged_at is null;
 if not found then return null; end if;
 if r.kind='result_entry' then perform pos_internal.result_scope(r.branch_id); else perform pos_internal.recovery_scope(r.branch_id); end if;
 return to_jsonb(r)-'business_id'-'user_id'-'scope';
end $function$;

CREATE OR REPLACE FUNCTION public.prepare_pos_operation(p_kind text, p_branch_id uuid, p_subject uuid, p_operation_id uuid, p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b uuid:=case when p_kind='result_entry' then pos_internal.result_scope(p_branch_id) else pos_internal.recovery_scope(p_branch_id) end; s text:=pos_internal.web_operation_scope(p_kind,p_branch_id,p_subject); u uuid:=auth.uid(); r pos_internal.web_operation_recovery%rowtype;
begin
 if p_operation_id is null or jsonb_typeof(p_args) is distinct from 'object' or pg_column_size(p_args)>500000 or (p_kind<>'result_entry' and jsonb_typeof(p_args->'p_items') is distinct from 'array') then
  raise exception using errcode='22023',message='Solicitud inválida';
 end if;
 if p_kind<>'result_entry' and jsonb_array_length(p_args->'p_items')=0 then raise exception using errcode='22023',message='No hay partidas'; end if;
 if p_kind='result_entry' and ((p_args->>'p_id')::uuid is distinct from p_operation_id or (p_args->>'p_branch')::uuid is distinct from p_branch_id) then
  raise exception using errcode='22023',message='Identificador o sucursal inválidos';
 end if;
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
 if p_kind='sale_return' and jsonb_typeof(p_args->'p_expected_quote') is distinct from 'object' then
  raise exception using errcode='22023',message='Se requiere una cotización de devolución. Actualiza la aplicación y vuelve a intentarlo.';
 end if;
 insert into pos_internal.web_operation_recovery(business_id,operation_id,user_id,branch_id,kind,scope,args) values(b,p_operation_id,u,p_branch_id,p_kind,s,p_args) returning * into r;
 return to_jsonb(r)-'business_id'-'user_id'-'scope';
end $function$;

CREATE OR REPLACE FUNCTION public.confirm_pos_operation(p_branch_id uuid, p_operation_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b uuid:=public.current_business_id(); r pos_internal.web_operation_recovery%rowtype; a jsonb; result jsonb; msg text;
begin
 select * into r from pos_internal.web_operation_recovery where business_id=b and branch_id=p_branch_id and operation_id=p_operation_id and user_id=auth.uid() for update;
 if not found then raise exception using errcode='42501',message='Operación no disponible'; end if;
 a:=r.args;
 perform pos_internal.web_operation_scope(r.kind,r.branch_id,case when r.kind='sale_return' then (a->>'p_sale_id')::uuid else null end);
 if r.status='pending' then
  begin
   case r.kind
   when 'transfer' then result:=jsonb_build_object('id',public.send_inventory_transfer(p_operation_id,p_branch_id,(a->>'p_destination_branch_id')::uuid,a->'p_items',a->>'p_note'));
   when 'sale_return' then result:=pos_internal.create_quoted_sale_return((a->>'p_sale_id')::uuid,a->'p_items',p_operation_id,a->>'p_reason',a->'p_expected_quote');
   when 'purchase' then result:=public.register_purchase(a->>'p_number',(a->>'p_supplier_id')::uuid,a->>'p_notes',a->'p_items',(a->>'p_cash_session_id')::uuid,p_branch_id,p_operation_id);
   when 'result_entry' then result:=public.register_result_entry(p_operation_id,p_branch_id,(a->>'p_date')::date,a->>'p_category',(a->>'p_amount')::numeric,a->>'p_concept',a->>'p_reference',(a->>'p_cash')::uuid);
   when 'supplier_return' then result:=public.register_purchase_return(a->>'p_number',(a->>'p_purchase_id')::uuid,a->>'p_notes',a->'p_items',(a->>'p_cash_session_id')::uuid,p_branch_id,p_operation_id);
   end case;
   if result is null then raise exception 'Respuesta vacía de operación'; end if;
   if r.kind in ('purchase','supplier_return') and result->>'status'='rejected' then
    update pos_internal.web_operation_recovery set status='rejected',response=result,message=result->>'message' where business_id=b and operation_id=p_operation_id returning * into r;
   else
    update pos_internal.web_operation_recovery set status='committed',response=result where business_id=b and operation_id=p_operation_id returning * into r;
   end if;
  exception when raise_exception or invalid_parameter_value or check_violation or invalid_text_representation or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
   get stacked diagnostics msg=MESSAGE_TEXT;
   update pos_internal.web_operation_recovery set status='rejected',message=msg where business_id=b and operation_id=p_operation_id returning * into r;
  end;
 end if;
 return to_jsonb(r)-'business_id'-'user_id'-'scope';
end $function$;

CREATE OR REPLACE FUNCTION public.ack_pos_operation(p_branch_id uuid, p_operation_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b uuid:=public.current_business_id(); r pos_internal.web_operation_recovery%rowtype;
begin
 select * into r from pos_internal.web_operation_recovery where business_id=b and branch_id=p_branch_id and operation_id=p_operation_id and user_id=auth.uid() for update;
 if not found or r.status='pending' then raise exception using errcode='42501',message='Operación no conciliable'; end if;
 perform pos_internal.web_operation_scope(r.kind,r.branch_id,case when r.kind='sale_return' then (r.args->>'p_sale_id')::uuid else null end);
 update pos_internal.web_operation_recovery set acknowledged_at=coalesce(acknowledged_at,now()) where business_id=b and operation_id=p_operation_id;
 return true;
end $function$;
-- Old web tabs must fail closed rather than write without recovery. The journal
-- calls the original function as owner; service_role retains its existing grant.
revoke execute on function public.register_result_entry(uuid,uuid,date,text,numeric,text,text,uuid) from public,anon,authenticated;
notify pgrst,'reload schema';
