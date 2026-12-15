-- One active offline authorization per branch. Stock remains physical until sale.
create table pos_internal.offline_sessions(
 id uuid primary key, business_id uuid not null, branch_id uuid not null,
 cash_id uuid not null, actor uuid not null, started timestamptz not null default now(),
 expires timestamptz not null default now()+interval '8 hours',
 finished timestamptz, ended_by uuid, emergency boolean not null default false
);
create unique index offline_one_branch on pos_internal.offline_sessions(branch_id) where finished is null;
create table pos_internal.offline_stock(
 session_id uuid references pos_internal.offline_sessions not null,
 inventory_id uuid primary key, product_id uuid not null, remaining integer not null check(remaining>=0),
 price numeric not null, unique(session_id,product_id)
);
create table pos_internal.offline_events(
 operation_id uuid primary key, session_id uuid references pos_internal.offline_sessions not null,
 captured_at timestamptz not null, received_at timestamptz not null default clock_timestamp(),
 request jsonb not null, result jsonb not null
);
alter table pos_internal.offline_sessions enable row level security;
alter table pos_internal.offline_stock enable row level security;
alter table pos_internal.offline_events enable row level security;
revoke all on pos_internal.offline_sessions,pos_internal.offline_stock,pos_internal.offline_events from public,anon,authenticated;
create function pos_internal.offline_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare reserved integer;
begin
 if tg_table_name='cash_sessions' then
   if exists(select 1 from pos_internal.offline_sessions where branch_id=old.branch_id and cash_id=old.id and finished is null) then
     raise exception 'Finaliza la terminal en /contingencia antes de cerrar la caja';
   end if;
 else
   select remaining into reserved from pos_internal.offline_stock where inventory_id=old.id;
   if found and (tg_op='DELETE' or new.stock<reserved or new.id<>old.id or new.product_id<>old.product_id or new.branch_id<>old.branch_id or new.business_id<>old.business_id) then
     raise exception 'Existencias reservadas por la terminal offline. Concilia y finaliza en /contingencia';
   end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function pos_internal.offline_guard() from public,anon,authenticated;
create trigger offline_cash before update of status,branch_id,business_id,id or delete on public.cash_sessions for each row execute function pos_internal.offline_guard();
create trigger offline_stock before update of stock,branch_id,business_id,id,product_id or delete on public.branch_inventory for each row execute function pos_internal.offline_guard();

create function public.offline_pos_v1(p_branch uuid,p_action text,p_session uuid,p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 b uuid:=pos_internal.recovery_scope(p_branch); u uuid:=auth.uid();
 s pos_internal.offline_sessions%rowtype; e pos_internal.offline_events%rowtype;
 c uuid; cap integer; catalog jsonb; op uuid; ts timestamptz; r jsonb;
 x jsonb; qty integer; pid uuid; price_now numeric; total numeric:=0; paid numeric;
 items jsonb:='[]'; quote jsonb;
begin
 if not exists(select 1 from public.profiles where id=u and active and business_id=b and role='admin')
 or not exists(select 1 from public.branches where id=p_branch and business_id=b and active)
 then raise exception 'Se requiere administrador activo de la sucursal'; end if;
 if p_action='status' then
   select * into s from pos_internal.offline_sessions where branch_id=p_branch and business_id=b and finished is null;
   return jsonb_build_object('active',found,'own',s.actor=u,'expires',s.expires,'cash',s.cash_id);
 end if;
 select id into c from public.cash_sessions where branch_id=p_branch and business_id=b and status='open' for update;
 if c is null then raise exception 'Abre la caja de esta sucursal'; end if;
 if p_action='open' then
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
   return jsonb_build_object('catalog',catalog,'startMs',floor(extract(epoch from s.started)*1000),'expiresMs',floor(extract(epoch from s.expires)*1000));
 end if;
 select * into s from pos_internal.offline_sessions where business_id=b and branch_id=p_branch and cash_id=c and finished is null for update;
 if not found then
   if p_action='finish' and exists(select 1 from pos_internal.offline_sessions where id=p_session and actor=u and branch_id=p_branch and business_id=b and finished is not null) then return '{"finished":true}'; end if;
   raise exception 'No hay autorización activa para esta caja';
 end if;
 if p_action='emergency' then
   if now()<s.expires or (p_data->>'expires')::timestamptz is distinct from s.expires then raise exception 'Solo se puede liberar la sesión vencida indicada'; end if;
 elsif s.id is distinct from p_session or s.actor<>u then raise exception 'La autorización pertenece a otra terminal o usuario'; end if;
 if p_action in ('finish','emergency') then
   delete from pos_internal.offline_stock where session_id=s.id;
   update pos_internal.offline_sessions set finished=clock_timestamp(),ended_by=u,emergency=p_action='emergency' where id=s.id;
   return '{"finished":true}';
 end if;
 if p_action is null or p_action not in ('sale','refund') then raise exception 'Acción inválida'; end if;
 op:=(p_data->>'id')::uuid; ts:=(p_data->>'createdAt')::timestamptz;
 select * into e from pos_internal.offline_events where operation_id=op;
 if found then
   if e.session_id<>s.id or e.request<>p_data then raise exception 'Operación con otros datos'; end if;
   return e.result;
 end if;
 if op is null or ts is null or ts<date_trunc('milliseconds',s.started) or ts>=s.expires or ts>clock_timestamp()+interval '1 minute'
 or jsonb_typeof(p_data->'lines') is distinct from 'array' or jsonb_array_length(p_data->'lines') not between 1 and 500
 then raise exception 'Fecha o venta fuera de autorización'; end if;
 if p_action='refund' then
   if exists(select 1 from public.sales where business_id=b and client_operation_id=op) then raise exception 'Venta registrada. Utiliza la devolución del POS'; end if;
   r:='{"status":"refunded"}';
 else
   if public.has_operational_subscription() is not true then raise exception 'Suscripción inactiva'; end if;
   for x in select value from jsonb_array_elements(p_data->'lines') order by value->>'product_id' loop
     pid:=(x->>'product_id')::uuid; qty:=(x->>'quantity')::integer;
     select t.sale_price into price_now from public.products t where t.id=pid and t.business_id=b and (to_jsonb(t)->>'archived_at') is null and t.sale_unit='piece' for share;
     if price_now is null or price_now*100 is distinct from (x->>'unitPrice')::numeric or qty is null or qty<1 then raise exception 'Precio o producto modificado. Verifica el catálogo'; end if;
     update pos_internal.offline_stock set remaining=remaining-qty where session_id=s.id and product_id=pid and remaining>=qty and price=price_now;
     if not found then raise exception 'Cantidad superior a la reserva'; end if;
     total:=total+price_now*qty;
     items:=items||jsonb_build_array(jsonb_build_object('product_id',pid,'quantity',qty));
   end loop;
   paid:=(p_data->>'paid')::numeric/100;
   if paid is null or paid<total or paid<>round(paid,2) or total*100 is distinct from (p_data->>'total')::numeric then raise exception 'Importe incorrecto'; end if;
   quote:=public.quote_pos_sale(items,p_branch,null,null);
   if (quote->>'discount')::numeric is distinct from 0 or (quote->>'total')::numeric is distinct from total then raise exception 'La promoción o el total cambió'; end if;
   if exists(select 1 from pos_internal.web_sale_operations where business_id=b and client_operation_id=op) then raise exception 'Operación ya utilizada'; end if;
   r:=pos_internal.create_web_sale_attributed(op,items,paid,'cash',p_branch,total,null,null,true,u);
   if (r->>'cash_session_id')::uuid is distinct from c or (r->>'total')::numeric is distinct from total or r->>'sale_id' is null then raise exception 'Caja o importe incorrecto'; end if;
   r:=jsonb_build_object('status','synced','serverId',r->>'sale_id','serverNumber',r->>'number');
 end if;
 insert into pos_internal.offline_events values(op,s.id,ts,clock_timestamp(),p_data,r);
 return r;
end $$;
revoke all on function public.offline_pos_v1(uuid,text,uuid,jsonb) from public,anon;
grant execute on function public.offline_pos_v1(uuid,text,uuid,jsonb) to authenticated;

