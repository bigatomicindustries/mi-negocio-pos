alter table public.mercadopago_connections add column checkout_refresh_until timestamptz, add column checkout_enabled boolean not null default true;
create table public.pos_payment_requests (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses,
 branch_id uuid not null references public.branches,
 seller_id uuid not null references public.profiles,
 operation_id uuid not null,
 collector_id text not null,
 input jsonb not null,
 snapshot jsonb not null,
 amount numeric(14,2) not null check (amount > 0),
 currency text not null default 'MXN' check (currency='MXN'),
 customer text, phone text,
 concept text not null, last_checked_at timestamptz,
 preference_id text unique, checkout_url text,
 status text not null default 'creating' check(status in
 ('creating','pending','processing','approved','rejected','cancelled','expired','refunded','disputed','paid_unrecorded','review')),
 sale_id uuid unique references public.sales,
 paid_id text unique, paid_at timestamptz,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '24 hours',
 unique(business_id,operation_id)
);
create index pos_payment_requests_branch_idx on public.pos_payment_requests(business_id,branch_id,created_at desc);
create table public.pos_payment_attempts (
 payment_id text primary key, request_id uuid not null references public.pos_payment_requests,
 status text not null, provider_updated_at timestamptz not null, amount numeric not null,
 currency text not null, collector_id text not null
);
create index pos_payment_attempt_request_idx on public.pos_payment_attempts(request_id);
alter table public.pos_payment_requests enable row level security;
alter table public.pos_payment_attempts enable row level security;
revoke all on public.pos_payment_requests,public.pos_payment_attempts from public,anon,authenticated;
grant select(id,business_id,branch_id,seller_id,amount,currency,customer,phone,concept,preference_id,checkout_url,status,sale_id,paid_at,created_at,expires_at)
 on public.pos_payment_requests to authenticated;
grant select,insert,update on public.pos_payment_requests,public.pos_payment_attempts to service_role;
create policy read_branch_links on public.pos_payment_requests for select to authenticated using (
 public.is_active_user() and public.has_role(array['admin','manager','cashier']) and
 business_id=public.current_business_id() and public.has_branch_access(branch_id));

-- Only the server can claim a preference. Repeated calls get the existing request.
create function public.prepare_checkout_link(p_operation uuid,p_branch uuid,p_items jsonb,p_kind text,p_value numeric,p_total numeric,p_customer text,p_phone text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 b uuid:=public.current_business_id(); u uuid:=auth.uid(); r public.pos_payment_requests; q jsonb;
 collector text; products jsonb; payload jsonb; business_name text;
begin
 if u is null or b is null or public.is_active_user() is not true or public.has_role(array['admin','manager','cashier']) is not true
 or public.has_operational_subscription() is not true or public.has_branch_access(p_branch) is not true
 or not exists(select from public.branches where id=p_branch and business_id=b and active)
 then raise exception 'Sin permiso para cobrar en esta sucursal'; end if;
 if p_operation is null or length(p_customer)>120 or (p_phone is not null and p_phone !~ '^[1-9][0-9]{7,14}$') then raise exception 'Datos inválidos'; end if;
 payload:=jsonb_build_object('items',p_items,'kind',p_kind,'value',p_value,'total',p_total,'customer',p_customer,'phone',p_phone);
 perform pg_advisory_xact_lock(hashtextextended(b::text||p_operation::text,0));
 select * into r from public.pos_payment_requests where business_id=b and operation_id=p_operation;
 if found then
   if r.seller_id<>u or r.branch_id<>p_branch or r.input<>payload then raise exception 'La operación ya existe con otros datos'; end if;
   return jsonb_build_object('id',r.id,'new',false);
 end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 if (select count(*) from public.pos_payment_requests where seller_id=u and created_at>now()-interval '1 minute')>=20 then raise exception 'Espera un momento antes de generar otro enlace'; end if;
 select mercadopago_user_id::text into collector from public.mercadopago_connections where business_id=b and live_mode and checkout_enabled for share;
 if collector is null then raise exception 'Vincula o renueva la cuenta de Mercado Pago'; end if;
 select name into strict business_name from public.businesses where id=b and active;
 q:=public.quote_pos_sale(p_items,p_branch,p_kind,p_value);
 if (q->>'total')::numeric is distinct from p_total or p_total<=0 then raise exception 'Revisa la cotización del carrito'; end if;
 select jsonb_object_agg(p.id,jsonb_build_object('name',p.name,'unit',p.sale_unit,'cost',p.cost_price)) into products
 from public.products p where p.business_id=b and p.id in(select (value->>'product_id')::uuid from jsonb_array_elements(p_items));
 insert into public.pos_payment_requests(business_id,branch_id,seller_id,operation_id,collector_id,input,snapshot,amount,customer,phone,concept)
 values(b,p_branch,u,p_operation,collector,payload,q||jsonb_build_object('products',products,'business',business_name),p_total,p_customer,p_phone,(select string_agg((i->>'quantity')||' × '||(products->(i->>'product_id')->>'name'),', ' order by i->>'product_id') from jsonb_array_elements(p_items) i))
 returning * into r;
 return jsonb_build_object('id',r.id,'new',true);
end $$;
revoke all on function public.prepare_checkout_link(uuid,uuid,jsonb,text,numeric,numeric,text,text) from public,anon,authenticated;
grant execute on function public.prepare_checkout_link(uuid,uuid,jsonb,text,numeric,numeric,text,text) to authenticated;

alter table public.sales drop constraint sales_payment_method_check,
 add constraint sales_payment_method_check check(payment_method in ('cash','card','transfer','payment_link')) not valid;
alter table public.sales validate constraint sales_payment_method_check;

-- A savepoint lets a verified payment survive inventory or register failures.
create function public.record_checkout_payment(p_request uuid,p_id text,p_state text,p_updated timestamptz,p_amount numeric,p_currency text,p_collector text,p_paid timestamptz)
returns void language plpgsql set search_path='' as $$
declare
 r public.pos_payment_requests; attempt public.pos_payment_attempts; line jsonb; product jsonb;
 stock_before numeric; qty numeric; sale uuid; session_id uuid; item_id uuid; next_status text;
begin
 select * into strict r from public.pos_payment_requests where id=p_request for update;
 select * into attempt from public.pos_payment_attempts where payment_id=p_id;
 if found and (attempt.request_id<>r.id or attempt.provider_updated_at>p_updated) then return; end if;
 insert into public.pos_payment_attempts values(p_id,r.id,p_state,p_updated,p_amount,p_currency,p_collector)
 on conflict(payment_id) do update set status=excluded.status,provider_updated_at=excluded.provider_updated_at
 where public.pos_payment_attempts.request_id=excluded.request_id and public.pos_payment_attempts.provider_updated_at<=excluded.provider_updated_at;
 if not found then return; end if;
 if r.collector_id<>p_collector or r.amount<>p_amount or r.currency<>p_currency then
   update public.pos_payment_requests set status='review' where id=r.id; return;
 end if;
 if r.paid_id is not null and r.paid_id<>p_id then
   if p_state='approved' then update public.pos_payment_requests set status='review' where id=r.id; end if;
   return;
 end if;
 if r.status='review' then return; end if;
 if r.status in ('refunded','disputed') and p_state='approved' then return; end if;
 if p_state<>'approved' then
   next_status:=case p_state when 'refunded' then 'refunded' when 'charged_back' then 'disputed' when 'in_mediation' then 'disputed'
    when 'in_process' then 'processing' when 'authorized' then 'processing' when 'pending' then 'pending'
    when 'cancelled' then 'cancelled' when 'rejected' then 'rejected' else 'review' end;
   if r.paid_id is null or next_status in ('refunded','disputed','review') then
    update public.pos_payment_requests set status=next_status where id=r.id;
   end if; return;
 end if;
 if r.sale_id is not null then return; end if;
 update public.pos_payment_requests set paid_id=p_id,paid_at=coalesce(p_paid,now()),status='paid_unrecorded' where id=r.id;
 begin
   select id into strict session_id from public.cash_sessions where business_id=r.business_id and branch_id=r.branch_id and status='open' order by opened_at desc limit 1 for share;
   insert into public.sales(business_id,branch_id,user_id,client_operation_id,number,subtotal,discount,promotion_details,total,paid_amount,change_due,payment_method,cash_session_id)
   values(r.business_id,r.branch_id,r.seller_id,r.id,'MP-'||r.id,(r.snapshot->>'subtotal')::numeric,(r.snapshot->>'discount')::numeric,r.snapshot->'promotions',r.amount,r.amount,0,'payment_link',session_id) returning id into sale;
   for line in select value from jsonb_array_elements(r.snapshot->'lines') order by value->>'product_id' loop
     product:=r.snapshot->'products'->(line->>'product_id'); qty:=(line->>'quantity')::numeric;
     select stock into strict stock_before from public.branch_inventory where business_id=r.business_id and branch_id=r.branch_id and product_id=(line->>'product_id')::uuid for update;
     if stock_before<qty then raise exception 'Existencias insuficientes'; end if;
     insert into public.sale_items(business_id,sale_id,product_id,name,quantity,unit_price,unit_cost,subtotal,sale_unit)
     values(r.business_id,sale,(line->>'product_id')::uuid,product->>'name',qty,(line->>'unit_price')::numeric,(product->>'cost')::numeric,(line->>'subtotal')::numeric,product->>'unit') returning id into item_id;
     update public.branch_inventory set stock=stock_before-qty,updated_at=now() where business_id=r.business_id and branch_id=r.branch_id and product_id=(line->>'product_id')::uuid;
     insert into public.inventory_movements(business_id,branch_id,user_id,product_id,movement_type,quantity,stock_before,stock_after,reference_id,note)
     values(r.business_id,r.branch_id,r.seller_id,(line->>'product_id')::uuid,'sale',-qty,stock_before,stock_before-qty,item_id,'Venta MP-'||r.id);
   end loop;
   update public.pos_payment_requests set sale_id=sale,status='approved' where id=r.id;
 exception when others then null; -- Payment stays durable and can be retried.
 end;
end $$;
revoke all on function public.record_checkout_payment(uuid,text,text,timestamptz,numeric,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.record_checkout_payment(uuid,text,text,timestamptz,numeric,text,text,timestamptz) to service_role;
notify pgrst,'reload schema';

create function public.checkout_link_connection(p_action text default 'status') returns jsonb
language plpgsql security definer set search_path='' as $$
declare b uuid:=public.current_business_id(); c public.mercadopago_connections;
begin
 if public.is_active_user() is not true or b is null or public.has_role(array['admin','manager','cashier']) is not true then raise exception 'Sin acceso'; end if;
 if p_action not in ('status','pause','resume','disconnect') or (p_action<>'status' and public.has_role(array['admin']) is not true) then raise exception 'Sin permiso para configurar'; end if;
 select * into c from public.mercadopago_connections where business_id=b for update;
 if not found then return jsonb_build_object('connected',false,'enabled',false); end if;
 if p_action='disconnect' then
   if exists(select from public.mercadopago_point_assignments where business_id=b) or exists(select from public.pos_payment_requests where business_id=b and (paid_id is not null or expires_at>now() or status in ('review','processing','creating','paid_unrecorded'))) then
     raise exception 'La cuenta tiene terminales o pagos asociados. Puedes pausar nuevos enlaces.';
   end if;
   delete from public.mercadopago_connections where id=c.id;
   return jsonb_build_object('connected',false,'enabled',false);
 elsif p_action in ('pause','resume') then
   update public.mercadopago_connections set checkout_enabled=(p_action='resume') where id=c.id returning * into c;
 end if;
 return jsonb_build_object('connected',c.live_mode,'enabled',c.checkout_enabled and c.live_mode and (c.expires_at is null or c.expires_at>now() or c.refresh_token is not null),
   'account',case when public.has_role(array['admin']) then c.mercadopago_user_id end,'connected_at',c.connected_at);
end $$;
revoke all on function public.checkout_link_connection(text) from public,anon,authenticated;
grant execute on function public.checkout_link_connection(text) to authenticated;
