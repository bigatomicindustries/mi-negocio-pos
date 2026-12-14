-- Manual installation only in Mi Negocio DEV. Never include in production migrations.
begin;
do $$ begin
 if (select system_identifier::text from pg_control_system()) <> '7692131729119822239'
 then raise exception 'Wrong cluster'; end if;
end $$;
create schema if not exists point_qa;
revoke all on schema point_qa from public,anon,authenticated,service_role;
create extension if not exists http with schema point_qa;
create table if not exists point_qa.run (
 singleton boolean primary key default true check(singleton),
 op uuid not null unique default gen_random_uuid(), secret bytea not null default extensions.gen_random_bytes(32),
 reference text not null default ('qa_'||encode(extensions.gen_random_bytes(24),'hex')),
 business uuid not null, branch uuid not null, cashier uuid not null, till uuid not null, product uuid not null,
 phase text not null default 'create', started timestamptz not null default now(),
 order_id text, payment_id text, sale_id uuid, tries integer not null default 0,
 due timestamptz not null default now(), diagnostic text
);
create table if not exists point_qa.events(
 op uuid, at timestamptz default clock_timestamp(),phase text, result text
);
revoke all on all tables in schema point_qa from public,anon,authenticated,service_role;

-- Service callers must first authenticate the QA administrator. One run per installation.
create or replace function public.point_qa_cart(p_cashier uuid,p_branch uuid,p_product uuid,p_start boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 b constant uuid:='d59fe01d-6c51-45b2-9595-02fb7ea539e4';
 till_id uuid; q point_qa.run%rowtype; items jsonb;
begin
 if p_branch is distinct from 'eb45f107-9a13-4de0-8f5a-355e8d924c61'::uuid or
    p_product is distinct from '364d9d39-58e4-424c-94ca-7e50be441034'::uuid or
    not exists(select from public.profiles p join public.profile_branches pb on pb.profile_id=p.id and pb.business_id=p.business_id
      join public.businesses bs on bs.id=p.business_id where p.id=p_cashier and p.active and p.role='admin'
      and p.business_id=b and pb.branch_id=p_branch and bs.active)
 then raise exception 'QA scope'; end if;
 perform pg_advisory_xact_lock(hashtextextended('point-qa-dev',0));
 select * into q from point_qa.run;
 if not found and p_start then
   perform set_config('request.jwt.claim.sub',p_cashier::text,true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',p_cashier,'role','authenticated')::text,true);
   items:=jsonb_build_array(jsonb_build_object('product_id',p_product,'quantity',1));
   select id into strict till_id from public.cash_sessions where business_id=b and branch_id=p_branch and status='open';
   if pos_internal.recovery_scope(p_branch) is distinct from b or public.has_operational_subscription() is not true
     or not exists(select from public.mercadopago_connections where business_id=b and mercadopago_user_id='3732279320')
     or not exists(select from public.products p join public.branch_inventory i on i.product_id=p.id and i.business_id=p.business_id
        where p.business_id=b and p.id=p_product and p.name='Producto TEST Android' and p.sale_price=20 and i.branch_id=p_branch and i.stock=10)
     or (public.quote_pos_sale(items,p_branch,null,null)->>'total')::numeric is distinct from 20
     or exists(select from pos_internal.web_sale_recovery where business_id=b and branch_id=p_branch and user_id=p_cashier and acknowledged_at is null)
   then raise exception 'QA preconditions'; end if;
   insert into point_qa.run(business,branch,cashier,till,product) values(b,p_branch,p_cashier,till_id,p_product) returning * into q;
 end if;
 if q.op is null then return jsonb_build_object('phase','ready'); end if;
 if q.cashier<>p_cashier then raise exception 'QA owner'; end if;
 return jsonb_build_object('phase',q.phase,'order',q.order_id,'payment',q.payment_id,'sale',q.sale_id,
    'ticket',(select number from public.sales where id=q.sale_id and business_id=b));
end $$;
revoke all on function public.point_qa_cart(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.point_qa_cart(uuid,uuid,uuid,boolean) to service_role;

-- Per-attempt proof. Only the database can sign the current phase and sequence.
create or replace function point_qa.proof(q point_qa.run) returns text language sql stable set search_path='' as $$
 select encode(extensions.hmac(convert_to(q.op::text||':'||q.phase||':'||q.tries::text,'UTF8'),q.secret,'sha256'),'hex')
$$;
create or replace function public.point_qa_authorize(p_proof text) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('phase',q.phase,'reference',q.reference,'id',q.order_id,'payment',q.payment_id)
 from point_qa.run q where q.phase in ('create','simulate','read') and point_qa.proof(q)=p_proof
 and q.started>now()-interval '30 minutes' and q.tries<14
$$;
revoke all on function public.point_qa_authorize(text) from public,anon,authenticated;
grant execute on function public.point_qa_authorize(text) to service_role;

create or replace function point_qa.tick() returns text language plpgsql set search_path='' as $$
declare q point_qa.run%rowtype; res point_qa.http_response; v jsonb; stage text; args jsonb; sale uuid; msg text;
begin
 select * into q from point_qa.run where phase in ('create','simulate','read') and due<=now() for update skip locked;
 if not found then return 'idle'; end if;
 stage:=q.phase;
 if q.started<now()-interval '30 minutes' or (stage='create' and q.started<now()-interval '10 minutes') then
   q.phase:='review'; msg:='timeout';
 else
   begin
     perform point_qa.http_set_curlopt('CURLOPT_TIMEOUT_MS','20000');
     res:=point_qa.http(('POST','https://pablbrladwjuczhazsms.supabase.co/functions/v1/point-sale-qa-dev',
       array[point_qa.http_header('x-qa-proof',point_qa.proof(q))],'application/json','{}')::point_qa.http_request);
     v:=res.content::jsonb;
     if res.status<>200 then
       msg:=case when v->>'code' ~ '^[a-z0-9_]{1,36}$' then v->>'code' else 'http_'||res.status end;
       if res.status=409 then q.phase:='review'; end if;
     elsif coalesce(v->>'id','') !~ '^ORDTST[A-Z0-9]{26}$' or coalesce(v->>'payment','') !~ '^PAY[A-Z0-9]{26}$'
        or (stage<>'create' and (q.order_id is distinct from (v->>'id') or q.payment_id is distinct from (v->>'payment'))) then
       q.phase:='review'; msg:='mismatch';
     elsif stage='create' and v->>'state'='created' then
       q.order_id:=v->>'id'; q.payment_id:=v->>'payment'; q.phase:='simulate';
     elsif stage<>'create' and v->>'state'='pending' then q.phase:='read';
     elsif stage<>'create' and v->>'state'='paid' then
       -- Only after the authenticated GET. Persist all sale effects together or none.
       begin
         perform set_config('request.jwt.claim.sub',q.cashier::text,true);
         perform set_config('request.jwt.claims',jsonb_build_object('sub',q.cashier,'role','authenticated')::text,true);
         if not exists(select from public.cash_sessions where id=q.till and branch_id=q.branch and business_id=q.business and status='open' for update)
           or not exists(select from public.branch_inventory where branch_id=q.branch and business_id=q.business and product_id=q.product and stock=10 for update)
           or not exists(select from public.mercadopago_connections where business_id=q.business and mercadopago_user_id='3732279320')
         then raise exception 'QA context changed'; end if;
         args:=jsonb_build_object('p_client_operation_id',q.op,'p_branch_id',q.branch,'p_payment_method','card',
            'p_items',jsonb_build_array(jsonb_build_object('product_id',q.product,'quantity',1)),
            'p_paid_amount',20,'p_expected_total',20,'p_point_qa',true);
         if public.prepare_recoverable_web_sale(args)->>'status' is distinct from 'pending' then raise exception 'QA conflict'; end if;
         insert into public.pos_point_orders(operation_id,business_id,branch_id,cashier_id,cash_session_id,merchant_id,terminal_id,amount,order_id,payment_id,outcome)
         values(q.op,q.business,q.branch,q.cashier,q.till,'3732279320','NEWLAND_N950__SBX0000001',20,q.order_id,q.payment_id,'paid');
         if public.finish_point_sale(q.op)->>'status' is distinct from 'committed' then raise exception 'QA not committed'; end if;
         select id into strict sale from public.sales where client_operation_id=q.op and business_id=q.business and total=20 and payment_method='card' and cash_session_id=q.till;
         perform public.acknowledge_recoverable_web_sale(q.branch,q.op);
         q.sale_id:=sale; q.phase:='committed';
       exception when others then msg:='sale_'||sqlstate; q.phase:='review'; end;
     else q.phase:='review'; msg:='provider_review'; end if;
   exception when others then msg:='transport_'||sqlstate; end;
 end if;
 -- Never repeat an uncertain simulation. Recover only by GET.
 if stage='simulate' and q.phase='simulate' then q.phase:='read'; end if;
 q.tries:=q.tries+1;
 if q.tries>=14 and q.phase<>'committed' then q.phase:='review'; end if;
 update point_qa.run set phase=q.phase,tries=q.tries,order_id=q.order_id,payment_id=q.payment_id,sale_id=q.sale_id,
  diagnostic=msg,due=now()+make_interval(secs=>least(120,2^q.tries)::integer) where op=q.op;
 insert into point_qa.events(op,phase,result) values(q.op,stage,coalesce(msg,q.phase));
 return coalesce(msg,q.phase);
end $$;
revoke all on all functions in schema point_qa from public,anon,authenticated,service_role;
select cron.schedule('point-sale-qa-dev','* * * * *','select point_qa.tick()');
notify pgrst,'reload schema';
commit;
