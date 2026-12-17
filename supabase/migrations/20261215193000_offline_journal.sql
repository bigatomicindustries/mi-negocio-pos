-- Keep existing clients on v1. New authorizations opt into protocol 2.
alter table pos_internal.offline_sessions
 add column opening_request jsonb, add column opening_response jsonb,
 add column closing_manifest jsonb;
create index offline_events_session on pos_internal.offline_events(session_id);
-- Only new leases enforce sequences. Old clients need no new payload fields.
create table pos_internal.offline_abandoned (
 id uuid primary key, actor uuid not null, branch_id uuid not null,
 abandoned_at timestamptz not null default now()
);
alter table pos_internal.offline_abandoned enable row level security;
revoke all on pos_internal.offline_abandoned from public,anon,authenticated;
create unique index offline_sequence on pos_internal.offline_events(session_id,(request->'sequence'))
 where request ? 'sequence' and jsonb_typeof(request->'sequence')='number';

create table pos_internal.offline_policy (
 singleton boolean primary key default true check(singleton),
 allow_open boolean not null default true, allow_v2 boolean not null default false
);
alter table pos_internal.offline_policy enable row level security;
revoke all on pos_internal.offline_policy from public,anon,authenticated;
insert into pos_internal.offline_policy default values;

-- Preserve the original web and mobile paths. Specialize the two audited
-- private writers only for a server-built quote. Fail closed on source drift.
-- Reassess these derivatives whenever the upstream routines change.
do $migration$
declare
 writer regprocedure:='pos_internal.create_pos_sale_attributed(jsonb,numeric,text,uuid,numeric,text,numeric,uuid)';
 journal regprocedure:='pos_internal.create_web_sale_attributed(uuid,jsonb,numeric,text,uuid,numeric,text,numeric,boolean,uuid)';
 body text;
begin
 if (select md5(prosrc) from pg_proc where oid=writer)<>'2c77dadc864a246c28dd1bf30106b89b'
 or (select md5(prosrc) from pg_proc where oid=journal)<>'e8e0075f3b6cbe958eebf394843b0960'
 or (select md5(prosrc) from pg_proc where oid='public.offline_pos_v1(uuid,text,uuid,jsonb)'::regprocedure)<>'2a87bfebcdf32876bb71822609f2e693'
 then raise exception 'Review offline writer dependencies before migration'; end if;
 body:=replace(pg_get_functiondef(writer),'pos_internal.create_pos_sale_attributed(', 'pos_internal.offline_write(p_authorized jsonb, ');
 body:=replace(body,'v_quote := public.quote_pos_sale(p_items,p_branch_id,p_manual_kind,p_manual_value);','v_quote := p_authorized;');
 if position('v_quote := p_authorized;' in body)=0 then raise exception 'Unexpected quote path'; end if;
 execute body;
 body:=replace(pg_get_functiondef(journal),'pos_internal.create_web_sale_attributed(', 'pos_internal.offline_post(p_authorized jsonb, ');
 body:=replace(body,'pos_internal.create_pos_sale_attributed(', 'pos_internal.offline_write(p_authorized, ');
 if position('pos_internal.offline_write(p_authorized,' in body)=0 then raise exception 'Unexpected posting path'; end if;
 execute body;
end $migration$;
revoke all on function pos_internal.offline_write(jsonb,jsonb,numeric,text,uuid,numeric,text,numeric,uuid) from public,anon,authenticated,service_role;
revoke all on function pos_internal.offline_post(jsonb,uuid,jsonb,numeric,text,uuid,numeric,text,numeric,boolean,uuid) from public,anon,authenticated,service_role;

create or replace function public.offline_pos_v1(p_branch uuid,p_action text,p_session uuid,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 b uuid:=pos_internal.recovery_scope(p_branch); u uuid:=auth.uid();
 s pos_internal.offline_sessions%rowtype; e pos_internal.offline_events%rowtype;
 c uuid; cap integer; catalog jsonb; op uuid; ts timestamptz; r jsonb;
 x jsonb; qty integer; pid uuid; price_now numeric; total numeric:=0; paid numeric;
 v2 boolean:=false; lines jsonb:='[]'; manifest jsonb; seq bigint;
 items jsonb:='[]'; quote jsonb;
begin
 if not exists(select 1 from public.profiles where id=u and active and business_id=b and role='admin')
 or not exists(select 1 from public.branches where id=p_branch and business_id=b and active)
 then raise exception 'Se requiere administrador activo de la sucursal'; end if;
 if p_action='status' then
   select * into s from pos_internal.offline_sessions where branch_id=p_branch and business_id=b and finished is null;
   return jsonb_build_object('active',found,'own',s.actor=u,'expires',s.expires,'cash',s.cash_id);
 end if;
 if p_action='finish' and exists(select 1 from pos_internal.offline_sessions
   where id=p_session and actor=u and branch_id=p_branch and business_id=b and finished is not null
   and not emergency and (opening_request is null or closing_manifest=p_data->'manifest'))
 then return jsonb_build_object('finished',true,'lease',p_session); end if;
 select id into c from public.cash_sessions where branch_id=p_branch and business_id=b and status='open' for update;
 if c is null then raise exception 'Abre la caja de esta sucursal'; end if;
 if p_action in ('open','abandon') then
   perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('offline-lease:'||p_session::text,0));
   if p_action='abandon' then
     if exists(select from pos_internal.offline_sessions where id=p_session) then
       raise exception 'Existe una reserva. Recupera la apertura antes de finalizar';
     end if;
     insert into pos_internal.offline_abandoned(id,actor,branch_id) values(p_session,u,p_branch) on conflict do nothing;
     return jsonb_build_object('abandoned',true,'lease',p_session);
   end if;
   if exists(select from pos_internal.offline_abandoned where id=p_session) then raise exception 'Solicitud descartada'; end if;
 end if;
 if p_action='open' then
   v2:=coalesce(p_data->>'protocol'='2',false);
   select * into s from pos_internal.offline_sessions where id=p_session for update;
   if found then
     if s.actor=u and s.business_id=b and s.branch_id=p_branch and s.cash_id=c and s.finished is null
       and s.opening_request=p_data and not exists(select from pos_internal.offline_events where session_id=s.id)
     then return s.opening_response; end if;
     raise exception 'No se puede reutilizar esta autorización';
   end if;
   if not exists(select from pos_internal.offline_policy where allow_open and (not v2 or allow_v2))
   then raise exception 'Nuevas autorizaciones deshabilitadas'; end if;
   cap:=(p_data->>'limit')::integer;
   if cap is null or cap not between 1 and 100 or (p_data->>'cash')::uuid is distinct from c
   or public.has_operational_subscription() is not true then raise exception 'Revisa el límite, la caja y la suscripción'; end if;
   if exists(select 1 from public.pos_promotions where business_id=b and active) then raise exception 'No se admiten promociones activas'; end if;
   if exists(select 1 from pos_internal.web_sale_recovery where business_id=b and branch_id=p_branch and acknowledged_at is null) then raise exception 'Concilia primero las ventas web pendientes'; end if;
   insert into pos_internal.offline_sessions(id,business_id,branch_id,cash_id,actor)
     values(p_session,b,p_branch,c,u) returning * into s;
   insert into pos_internal.offline_stock(session_id,inventory_id,product_id,remaining,price)
    select s.id,i.id,t.id,least(cap,i.stock)::integer,t.sale_price from public.branch_inventory i
    join public.products t on t.id=i.product_id and t.business_id=b
    where i.branch_id=p_branch and i.business_id=b and t.sale_unit='piece' and (to_jsonb(t)->>'archived_at') is null
    and i.stock>=1 and trunc(i.stock)=i.stock and t.sale_price>0 and round(t.sale_price,2)=t.sale_price
    order by i.product_id limit 10001 for update of i,t;
   select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'barcode',coalesce(t.barcode,''),'price',o.price*100,'stock',o.remaining) order by t.name,t.id)
    into catalog from pos_internal.offline_stock o join public.products t on t.id=o.product_id where o.session_id=s.id;
   if catalog is null or jsonb_array_length(catalog)>10000 then raise exception 'Se requieren entre 1 y 10000 productos por pieza con existencias'; end if;
   r:=jsonb_build_object('catalog',catalog,'startMs',floor(extract(epoch from s.started)*1000),'expiresMs',floor(extract(epoch from s.expires)*1000));
   if v2 then
     r:=r||jsonb_build_object('protocol',2,'lease',s.id);
     update pos_internal.offline_sessions set opening_request=p_data,opening_response=r where id=s.id;
   end if;
   return r;
 end if;
 select * into s from pos_internal.offline_sessions where business_id=b and branch_id=p_branch and cash_id=c and finished is null for update;
 if not found then
   raise exception 'No hay autorización activa para esta caja';
 end if;
 if p_action='emergency' then
   if now()<s.expires or (p_data->>'expires')::timestamptz is distinct from s.expires then raise exception 'Solo se puede liberar la sesión vencida indicada'; end if;
 elsif s.id is distinct from p_session or s.actor<>u then raise exception 'La autorización pertenece a otra terminal o usuario'; end if;
 v2:=s.opening_request is not null;
 if v2 and p_action in ('finish','audit') then
   select coalesce(jsonb_agg(operation_id order by (request->>'sequence')::bigint),'[]'::jsonb)
    into manifest from pos_internal.offline_events where session_id=s.id;
   if p_action='audit' then return jsonb_build_object('manifest',manifest,'lease',s.id); end if;
   if p_data->'manifest' is distinct from manifest then raise exception 'Manifiesto incompleto. Conserva la reserva'; end if;
   update pos_internal.offline_sessions set closing_manifest=manifest where id=s.id;
 end if;
 if p_action in ('finish','emergency') then
   delete from pos_internal.offline_stock where session_id=s.id;
   update pos_internal.offline_sessions set finished=clock_timestamp(),ended_by=u,emergency=p_action='emergency' where id=s.id;
   return jsonb_build_object('finished',true,'lease',s.id);
 end if;
 if p_action is null or p_action not in ('sale','refund') then raise exception 'Acción inválida'; end if;
 op:=(p_data->>'id')::uuid; ts:=(p_data->>'createdAt')::timestamptz;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('web-sale:'||b::text||':'||op::text,0));
 select * into e from pos_internal.offline_events where operation_id=op;
 if found then
   if e.session_id<>s.id or e.request<>p_data then raise exception 'Operación con otros datos'; end if;
   return e.result;
 end if;
 if op is null or ts is null or ts<date_trunc('milliseconds',s.started) or ts>=s.expires or ts>clock_timestamp()+interval '1 minute'
 or jsonb_typeof(p_data->'lines') is distinct from 'array' or jsonb_array_length(p_data->'lines') not between 1 and 500
 then raise exception 'Fecha o venta fuera de autorización'; end if;
 if v2 then
   if jsonb_typeof(p_data->'paid') is distinct from 'number' or jsonb_typeof(p_data->'total') is distinct from 'number'
      or jsonb_typeof(p_data->'sequence') is distinct from 'number'
      or (p_data->>'paid')::numeric not between 1 and 9007199254740991
   then raise exception 'Importes o secuencia inválidos'; end if;
   seq:=(p_data->>'sequence')::bigint;
   if seq is distinct from (select count(*)+1 from pos_internal.offline_events where session_id=s.id)
   then raise exception 'Secuencia incompleta'; end if;
 end if;
 if p_action='refund' then
   if exists(select 1 from public.sales where business_id=b and client_operation_id=op) then raise exception 'Venta registrada. Utiliza la devolución del POS'; end if;
   r:='{"status":"refunded"}';
 else
   if public.has_operational_subscription() is not true then raise exception 'Suscripción inactiva'; end if;
   if (select count(distinct (value->>'product_id')::uuid) from jsonb_array_elements(p_data->'lines'))<>jsonb_array_length(p_data->'lines')
   then raise exception 'Productos repetidos o inválidos'; end if;
   for x in select value from jsonb_array_elements(p_data->'lines') order by value->>'product_id' loop
     pid:=(x->>'product_id')::uuid; qty:=(x->>'quantity')::integer;
     select t.sale_price into price_now from public.products t where t.id=pid and t.business_id=b and (to_jsonb(t)->>'archived_at') is null and t.sale_unit='piece' for share;
     if price_now is null then raise exception 'Producto no disponible'; end if;
     if v2 then
       select price into price_now from pos_internal.offline_stock where session_id=s.id and product_id=pid;
     end if;
     if price_now is null or price_now*100 is distinct from (x->>'unitPrice')::numeric or qty is null or qty<1 then raise exception 'Precio o producto modificado. Verifica el catálogo'; end if;
     update pos_internal.offline_stock set remaining=remaining-qty where session_id=s.id and product_id=pid and remaining>=qty and price=price_now;
     if not found then raise exception 'Cantidad superior a la reserva'; end if;
     lines:=lines||jsonb_build_array(jsonb_build_object('product_id',pid,'quantity',qty,'unit_price',price_now,'subtotal',price_now*qty));
     total:=total+price_now*qty;
     items:=items||jsonb_build_array(jsonb_build_object('product_id',pid,'quantity',qty));
   end loop;
   paid:=(p_data->>'paid')::numeric/100;
   if paid is null or paid<total or paid<>round(paid,2) or total*100 is distinct from (p_data->>'total')::numeric then raise exception 'Importe incorrecto'; end if;
   if v2 then
     quote:=jsonb_build_object('subtotal',total,'discount',0,'total',total,'lines',lines,'promotions','[]'::jsonb);
   else
     quote:=public.quote_pos_sale(items,p_branch,null,null);
   end if;
   if (quote->>'discount')::numeric is distinct from 0 or (quote->>'total')::numeric is distinct from total then raise exception 'La promoción o el total cambió'; end if;
   if exists(select 1 from pos_internal.web_sale_operations where business_id=b and client_operation_id=op) then raise exception 'Operación ya utilizada'; end if;
   if v2 then
     r:=pos_internal.offline_post(quote,op,items,paid,'cash',p_branch,total,null,null,true,u);
   else
     r:=pos_internal.create_web_sale_attributed(op,items,paid,'cash',p_branch,total,null,null,true,u);
   end if;
   if (r->>'cash_session_id')::uuid is distinct from c or (r->>'total')::numeric is distinct from total or r->>'sale_id' is null then raise exception 'Caja o importe incorrecto'; end if;
   r:=jsonb_build_object('status','synced','serverId',r->>'sale_id','serverNumber',r->>'number');
 end if;
 if v2 then r:=r||jsonb_build_object('operation',op,'lease',s.id,'sequence',seq,'total',p_data->'total'); end if;
 insert into pos_internal.offline_events values(op,s.id,ts,clock_timestamp(),p_data,r);
 return r;
end $$;
revoke all on function public.offline_pos_v1(uuid,text,uuid,jsonb) from public,anon;
grant execute on function public.offline_pos_v1(uuid,text,uuid,jsonb) to authenticated;

