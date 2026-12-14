-- POS-004: keep unacknowledged requests durable across devices.
alter table public.pos_payment_requests add column creation_ack_at timestamptz;
update public.pos_payment_requests set creation_ack_at=now()
 where checkout_url is not null or sale_id is not null or refund_confirmed_at is not null;
create index checkout_creation_pending on public.pos_payment_requests(business_id,seller_id,branch_id,created_at)
 where creation_ack_at is null;
create table pos_internal.checkout_abandoned_intents (
 business_id uuid not null, seller_id uuid not null, branch_id uuid not null, operation_id uuid not null,
 created_at timestamptz not null default now(), primary key(business_id,operation_id)
);
alter table pos_internal.checkout_abandoned_intents enable row level security;
revoke all on pos_internal.checkout_abandoned_intents from public,anon,authenticated;

create function public.prepare_checkout_link_recoverable(p_operation uuid,p_branch uuid,p_items jsonb,p_kind text,p_value numeric,p_total numeric,p_customer text,p_phone text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b uuid:=public.current_business_id(); u uuid:=auth.uid(); r public.pos_payment_requests;
begin
 if u is null or b is null or public.is_active_user() is not true or public.has_role(array['admin','manager','cashier']) is not true
 or public.has_branch_access(p_branch) is not true then raise exception 'Sin permiso'; end if;
 if p_operation is null then raise exception 'Referencia requerida'; end if;
 perform pg_advisory_xact_lock(hashtextextended(b::text||':'||u::text||':'||p_branch::text||':checkout-creation',0));
 if exists(select from pos_internal.checkout_abandoned_intents where business_id=b and operation_id=p_operation) then
   raise exception 'La intención fue descartada'; end if;
 select * into r from public.pos_payment_requests where business_id=b and operation_id=p_operation;
 if found then
   if r.seller_id<>u or r.branch_id<>p_branch or r.input<>jsonb_build_object('items',p_items,'kind',p_kind,'value',p_value,'total',p_total,'customer',p_customer,'phone',p_phone)
     then raise exception 'La operación ya existe con otros datos'; end if;
   return jsonb_build_object('id',r.id,'new',false);
 end if;
 select * into r from public.pos_payment_requests where business_id=b and seller_id=u and branch_id=p_branch and creation_ack_at is null
 order by created_at,id limit 1;
 if found then return jsonb_build_object('id',r.id,'new',false,'recovery',true); end if;
 return public.prepare_checkout_link(p_operation,p_branch,p_items,p_kind,p_value,p_total,p_customer,p_phone);
end $$;
revoke all on function public.prepare_checkout_link_recoverable(uuid,uuid,jsonb,text,numeric,numeric,text,text) from public,anon,authenticated;
grant execute on function public.prepare_checkout_link_recoverable(uuid,uuid,jsonb,text,numeric,numeric,text,text) to authenticated;

create function public.list_checkout_creation_recovery(p_branch uuid,p_operation uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b uuid:=public.current_business_id(); u uuid:=auth.uid();
begin
 if u is null or b is null or public.is_active_user() is not true or public.has_role(array['admin','manager','cashier']) is not true
 or public.has_branch_access(p_branch) is not true then raise exception 'Sin permiso'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'operation',r.operation_id,'concept',r.concept,'status',r.status,
  'known',r.checkout_url is not null or r.sale_id is not null or r.refund_confirmed_at is not null) order by r.created_at,r.id)
 from public.pos_payment_requests r where r.business_id=b and r.seller_id=u and r.branch_id=p_branch and (r.creation_ack_at is null or r.operation_id=p_operation)),'[]'::jsonb);
end $$;
revoke all on function public.list_checkout_creation_recovery(uuid,uuid) from public,anon,authenticated;
grant execute on function public.list_checkout_creation_recovery(uuid,uuid) to authenticated;

create function public.acknowledge_checkout_creation(p_request uuid) returns void
language plpgsql security definer set search_path='' as $$
declare r public.pos_payment_requests;
begin
 if auth.uid() is null or public.is_active_user() is not true or public.has_role(array['admin','manager','cashier']) is not true then raise exception 'Sin permiso'; end if;
 select * into r from public.pos_payment_requests where id=p_request and business_id=public.current_business_id() and seller_id=auth.uid() for update;
 if not found or public.has_branch_access(r.branch_id) is not true then raise exception 'Solicitud no disponible'; end if;
 if r.checkout_url is null and r.sale_id is null and r.refund_confirmed_at is null then raise exception 'La solicitud sigue incierta'; end if;
 update public.pos_payment_requests set creation_ack_at=coalesce(creation_ack_at,now()) where id=r.id;
end $$;
revoke all on function public.acknowledge_checkout_creation(uuid) from public,anon,authenticated;
grant execute on function public.acknowledge_checkout_creation(uuid) to authenticated;

create function public.abandon_checkout_intent(p_branch uuid,p_operation uuid) returns void
language plpgsql security definer set search_path='' as $$
declare b uuid:=public.current_business_id(); u uuid:=auth.uid();
begin
 if u is null or b is null or p_operation is null or public.is_active_user() is not true
 or public.has_role(array['admin','manager','cashier']) is not true or public.has_branch_access(p_branch) is not true then raise exception 'Sin permiso'; end if;
 perform pg_advisory_xact_lock(hashtextextended(b::text||':'||u::text||':'||p_branch::text||':checkout-creation',0));
 if exists(select from public.pos_payment_requests where business_id=b and operation_id=p_operation) then raise exception 'La solicitud ya existe; recupérala'; end if;
 insert into pos_internal.checkout_abandoned_intents(business_id,seller_id,branch_id,operation_id) values(b,u,p_branch,p_operation) on conflict do nothing;
end $$;
revoke all on function public.abandon_checkout_intent(uuid,uuid) from public,anon,authenticated;
grant execute on function public.abandon_checkout_intent(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
