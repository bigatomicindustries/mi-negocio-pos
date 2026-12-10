-- Durable web-sale recovery journal. Existing receipt RPCs remain compatible.
create table pos_internal.web_sale_recovery (
 business_id uuid not null,
 client_operation_id uuid not null,
 user_id uuid not null,
 branch_id uuid not null,
 args jsonb not null,
 status text not null default 'pending' check(status in ('pending','committed','rejected')),
 response jsonb,
 message text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 acknowledged_at timestamptz,
 primary key(business_id,client_operation_id),
 check (acknowledged_at is null or status <> 'pending')
);
alter table pos_internal.web_sale_recovery enable row level security;
revoke all on pos_internal.web_sale_recovery from public, anon, authenticated;
create unique index web_sale_recovery_one_open on pos_internal.web_sale_recovery(business_id,user_id,branch_id) where acknowledged_at is null;
create index web_sale_recovery_branch_open on pos_internal.web_sale_recovery(business_id,branch_id,created_at) where acknowledged_at is null;

create function pos_internal.recovery_scope(p_branch_id uuid) returns uuid
language plpgsql stable set search_path='' as $$
declare b uuid := public.current_business_id();
begin
 if auth.uid() is null or b is null or public.is_active_user() is not true
 or public.has_branch_access(p_branch_id) is not true
 or not exists(select 1 from public.branches where id=p_branch_id and business_id=b)
 or not exists(select 1 from public.profiles where id=auth.uid() and business_id=b and role in ('admin','manager','cashier'))
 then raise exception using errcode='42501',message='No tienes acceso a esta sucursal'; end if;
 return b;
end $$;
revoke all on function pos_internal.recovery_scope(uuid) from public,anon,authenticated;

create function public.prepare_recoverable_web_sale(p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 br uuid := (p_args->>'p_branch_id')::uuid;
 op uuid := (p_args->>'p_client_operation_id')::uuid;
 b uuid := pos_internal.recovery_scope(br);
 u uuid := auth.uid();
 r pos_internal.web_sale_recovery%rowtype;
begin
 if op is null or jsonb_typeof(p_args) is distinct from 'object'
 or jsonb_typeof(p_args->'p_items') is distinct from 'array'
 or jsonb_typeof(p_args->'p_expected_total') is distinct from 'number'
 or jsonb_typeof(p_args->'p_paid_amount') is distinct from 'number'
 or (p_args->>'p_payment_method') is null
 or (p_args->>'p_payment_method') not in ('cash','card','transfer')
 or (p_args->>'p_expected_total')::numeric < 0 or (p_args->>'p_paid_amount')::numeric < 0
 then raise exception 'Solicitud de venta inválida'; end if;
 if jsonb_array_length(p_args->'p_items')=0 or pg_column_size(p_args)>500000
 or exists(select 1 from jsonb_array_elements(p_args->'p_items') i where
   (i->>'product_id')::uuid is null or jsonb_typeof(i->'quantity') is distinct from 'number' or (i->>'quantity')::numeric<=0)
 then raise exception 'Partidas de venta inválidas'; end if;
 if (p_args->>'p_manual_kind') is not null and (p_args->>'p_manual_kind') not in ('percent','fixed')
 then raise exception 'Descuento inválido'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('web-sale-recovery:'||b::text||':'||u::text||':'||br::text,0));
 select * into r from pos_internal.web_sale_recovery where business_id=b and client_operation_id=op;
 if found then
   if r.user_id<>u or r.branch_id<>br or r.args<>p_args then raise exception using errcode='23505',message='Operación con otros datos'; end if;
   return jsonb_build_object('args',r.args,'status',r.status);
 end if;
 if exists(select 1 from pos_internal.web_sale_recovery where business_id=b and user_id=u and branch_id=br and acknowledged_at is null)
 then raise exception using errcode='23505',message='Existe una venta por conciliar en esta sucursal'; end if;
 insert into pos_internal.web_sale_recovery(business_id,client_operation_id,user_id,branch_id,args) values(b,op,u,br,p_args);
 return jsonb_build_object('args',p_args,'status','pending');
end $$;

create function public.confirm_recoverable_web_sale(p_branch_id uuid,p_operation_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); r pos_internal.web_sale_recovery%rowtype; result jsonb; detail text; msg text;
begin
 select * into r from pos_internal.web_sale_recovery where business_id=b and client_operation_id=p_operation_id and branch_id=p_branch_id and user_id=auth.uid() for update;
 if not found then raise exception using errcode='42501',message='Operación no disponible'; end if;
 if r.status='committed' then return jsonb_build_object('status','committed','response',r.response); end if;
 if r.status='rejected' then return jsonb_build_object('status','rejected','message',r.message); end if;
 begin
  result:=pos_internal.create_web_sale(p_operation_id,r.args->'p_items',(r.args->>'p_paid_amount')::numeric,r.args->>'p_payment_method',p_branch_id,(r.args->>'p_expected_total')::numeric,r.args->>'p_manual_kind',(r.args->>'p_manual_value')::numeric,true);
 exception when raise_exception then
  get stacked diagnostics detail=PG_EXCEPTION_DETAIL,msg=MESSAGE_TEXT;
  if detail is distinct from 'POS_WEB_SALE_REJECTED' then raise; end if;
  update pos_internal.web_sale_recovery set status='rejected',message=msg,updated_at=now() where business_id=b and client_operation_id=p_operation_id;
  return jsonb_build_object('status','rejected','message',msg);
 end;
 update pos_internal.web_sale_recovery set status='committed',response=result,updated_at=now() where business_id=b and client_operation_id=p_operation_id;
 return jsonb_build_object('status','committed','response',result);
end $$;

create function public.acknowledge_recoverable_web_sale(p_branch_id uuid,p_operation_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id);
begin
 update pos_internal.web_sale_recovery set acknowledged_at=coalesce(acknowledged_at,now()) where business_id=b and client_operation_id=p_operation_id and branch_id=p_branch_id and user_id=auth.uid() and status in ('committed','rejected');
 if not found then raise exception using errcode='42501',message='Operación no conciliable'; end if;
 return true;
end $$;

create function public.list_recoverable_web_sales(p_branch_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch_id); u uuid:=auth.uid(); supervisor boolean;
begin
 select role in ('admin','manager') into supervisor from public.profiles where id=u and business_id=b;
 return coalesce((select jsonb_agg(jsonb_build_object(
 'operation_id',r.client_operation_id,'user_id',r.user_id,'cashier',p.full_name,'status',r.status,'created_at',r.created_at,
 'total',r.args->'p_expected_total','payment_method',r.args->>'p_payment_method','sale_number',r.response->>'number',
 'message',r.message,'own',r.user_id=u,'args',case when r.user_id=u then r.args else null end
 ) order by (r.user_id=u) desc,r.created_at) from (
 select * from pos_internal.web_sale_recovery where business_id=b and branch_id=p_branch_id and acknowledged_at is null and (user_id=u or supervisor)
 order by (user_id=u) desc,created_at limit 100
 ) r left join public.profiles p on p.id=r.user_id and p.business_id=b),'[]'::jsonb);
end $$;
revoke all on function public.prepare_recoverable_web_sale(jsonb) from public,anon,authenticated;
revoke all on function public.confirm_recoverable_web_sale(uuid,uuid) from public,anon,authenticated;
revoke all on function public.acknowledge_recoverable_web_sale(uuid,uuid) from public,anon,authenticated;
revoke all on function public.list_recoverable_web_sales(uuid) from public,anon,authenticated;
grant execute on function public.prepare_recoverable_web_sale(jsonb),public.confirm_recoverable_web_sale(uuid,uuid),public.acknowledge_recoverable_web_sale(uuid,uuid),public.list_recoverable_web_sales(uuid) to authenticated;
notify pgrst,'reload schema';
