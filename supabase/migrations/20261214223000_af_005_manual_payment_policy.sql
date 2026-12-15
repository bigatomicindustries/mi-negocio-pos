-- AF-005: opt-in controls for manual external tenders; no automatic bank verification.
create table pos_internal.manual_payment_policies (
 business_id uuid primary key references public.businesses(id),
 require_reference boolean not null default false,
 approval_threshold numeric(12,2) check(approval_threshold>0),
 updated_by uuid not null, updated_at timestamptz not null default now()
);
alter table pos_internal.manual_payment_policies enable row level security;
revoke all on pos_internal.manual_payment_policies from public,anon,authenticated;
create table pos_internal.manual_payment_approvals (
 business_id uuid not null references public.businesses(id),
 operation_id uuid not null, branch_id uuid not null references public.branches(id),
 cashier_id uuid not null, args jsonb not null, amount numeric(12,2) not null check(amount>0),
 requested_at timestamptz not null default now(), approved_by uuid, approved_at timestamptz,
 consumed_at timestamptz, primary key(business_id,operation_id),
 check(approved_by is null or approved_by<>cashier_id)
);
alter table pos_internal.manual_payment_approvals enable row level security;
revoke all on pos_internal.manual_payment_approvals from public,anon,authenticated;
create function public.get_manual_payment_policy() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b uuid:=public.current_business_id(); p pos_internal.manual_payment_policies;
begin
 if auth.uid() is null or b is null or public.is_active_user() is not true then raise exception 'Sin permiso' using errcode='42501';end if;
 select * into p from pos_internal.manual_payment_policies where business_id=b;
 return jsonb_build_object('require_reference',coalesce(p.require_reference,false),'approval_threshold',p.approval_threshold);
end $$;
create function public.set_manual_payment_policy(p_require_reference boolean,p_approval_threshold numeric) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b uuid:=public.current_business_id();
begin
 if auth.uid() is null or b is null or public.is_active_user() is not true or public.has_role(array['admin']) is not true then raise exception 'Solo el administrador puede configurar la política' using errcode='42501';end if;
 if p_require_reference is null or (p_approval_threshold is not null and (p_approval_threshold<=0 or p_approval_threshold>9999999999.99 or p_approval_threshold<>round(p_approval_threshold,2))) then raise exception 'Límite inválido';end if;
 insert into pos_internal.manual_payment_policies(business_id,require_reference,approval_threshold,updated_by) values(b,p_require_reference,p_approval_threshold,auth.uid())
 on conflict(business_id) do update set require_reference=excluded.require_reference,approval_threshold=excluded.approval_threshold,updated_by=auth.uid(),updated_at=now();
 return public.get_manual_payment_policy();
end $$;
create function pos_internal.manual_policy_amount(a jsonb) returns numeric
language sql immutable set search_path='' as $$
 select case when a->>'p_point'='true' then 0::numeric when a->>'p_payment_method' in ('card','transfer') then (a->>'p_expected_total')::numeric
 when a->>'p_payment_method'='mixed' then coalesce((a->'p_payments'->>'card')::numeric,0)+coalesce((a->'p_payments'->>'transfer')::numeric,0) else 0 end
$$;
create function pos_internal.check_manual_policy_references(a jsonb,p_required boolean) returns void
language plpgsql set search_path='' as $$
declare m text;
begin
 perform pos_internal.validate_manual_payment_meta(a);
 if not p_required or a->>'p_point'='true' then return;end if;
 foreach m in array array['card','transfer'] loop
  if (a->>'p_payment_method'=m or (a->>'p_payment_method'='mixed' and coalesce((a->'p_payments'->>m)::numeric,0)>0)) and nullif(btrim(a->'p_manual_payment_meta'->m->>'reference'),'') is null
  then raise exception 'La referencia de % es obligatoria',m using errcode='22023';end if;
 end loop;
end $$;
create function public.request_manual_payment_approval(p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare br uuid:=(p_args->>'p_branch_id')::uuid; b uuid:=pos_internal.recovery_scope(br); u uuid:=auth.uid();
 op uuid:=(p_args->>'p_client_operation_id')::uuid; p pos_internal.manual_payment_policies; r pos_internal.manual_payment_approvals; amount numeric; q jsonb;
begin
 if op is null or jsonb_typeof(p_args) is distinct from 'object' or pg_column_size(p_args)>500000 then raise exception 'Solicitud inválida';end if;
 select * into p from pos_internal.manual_payment_policies where business_id=b;
 amount:=pos_internal.manual_policy_amount(p_args);
 if coalesce(amount,0)<=0 then return jsonb_build_object('status','not_required');end if;
 perform pos_internal.check_manual_policy_references(p_args,coalesce(p.require_reference,false));
 if p.approval_threshold is null or amount<p.approval_threshold then return jsonb_build_object('status','not_required');end if;
 if p_args->>'p_payment_method'='mixed' and not coalesce(pos_internal.valid_mixed_payments(p_args->'p_payments',(p_args->>'p_expected_total')::numeric,2),false) then raise exception 'Importes mixtos inválidos';end if;
 q:=public.quote_pos_sale(p_args->'p_items',br,p_args->>'p_manual_kind',(p_args->>'p_manual_value')::numeric);
 if (q->>'total')::numeric is distinct from (p_args->>'p_expected_total')::numeric or (p_args->>'p_paid_amount')::numeric is distinct from (q->>'total')::numeric then raise exception 'El importe cambió. Actualiza la cotización.';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('manual-approval:'||b::text||':'||op::text,0));
 select * into r from pos_internal.manual_payment_approvals where business_id=b and operation_id=op for update;
 if found then
  if r.cashier_id<>u or r.branch_id<>br or r.consumed_at is not null then raise exception 'Autorización no disponible' using errcode='42501';end if;
  if r.args=p_args and r.approved_at>now()-interval '15 minutes' then return jsonb_build_object('status','approved');end if;
  if r.args=p_args and r.requested_at>now()-interval '30 minutes' and r.approved_at is null then return jsonb_build_object('status','pending');end if;
 end if;
 insert into pos_internal.manual_payment_approvals(business_id,operation_id,branch_id,cashier_id,args,amount) values(b,op,br,u,p_args,amount)
 on conflict(business_id,operation_id) do update set args=excluded.args,amount=excluded.amount,requested_at=now(),approved_by=null,approved_at=null;
 return jsonb_build_object('status','pending');
end $$;
create function public.list_manual_payment_approvals(p_branch uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch);
begin
 if public.has_role(array['admin','manager']) is not true then raise exception 'Sin permiso' using errcode='42501';end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.requested_at desc) from (
 select a.operation_id,a.cashier_id,p.full_name cashier,a.amount,a.args->>'p_payment_method' method,a.args->'p_payments' parts,a.args->'p_manual_payment_meta' meta,a.args->'p_expected_total' total,a.requested_at,a.approved_at,a.approved_by,
 encode(sha256(convert_to(a.args::text,'UTF8')),'hex') fingerprint
 from pos_internal.manual_payment_approvals a join public.profiles p on p.id=a.cashier_id and p.business_id=b
 where a.business_id=b and a.branch_id=p_branch and a.consumed_at is null and a.requested_at>now()-interval '30 minutes'
 order by a.requested_at desc limit 100) x),'[]'::jsonb);
end $$;
create function public.approve_manual_payment(p_branch uuid,p_operation uuid,p_fingerprint text) returns boolean
language plpgsql security definer set search_path='' as $$
declare b uuid:=pos_internal.recovery_scope(p_branch); u uuid:=auth.uid();
begin
 if public.has_role(array['admin','manager']) is not true then raise exception 'Sin permiso' using errcode='42501';end if;
 update pos_internal.manual_payment_approvals a set approved_by=u,approved_at=now()
 where a.business_id=b and a.branch_id=p_branch and a.operation_id=p_operation and a.cashier_id<>u and a.consumed_at is null and a.requested_at>now()-interval '30 minutes'
 and encode(sha256(convert_to(a.args::text,'UTF8')),'hex')=p_fingerprint;
 if not found then raise exception 'La solicitud cambió, venció o corresponde a tu propio cobro' using errcode='42501';end if;
 return true;
end $$;
create function pos_internal.enforce_manual_payment_policy() returns trigger
language plpgsql security definer set search_path='' as $$
declare p pos_internal.manual_payment_policies; amount numeric; q jsonb;
begin
 amount:=pos_internal.manual_policy_amount(new.args);
 if coalesce(amount,0)<=0 then return new;end if;
 select * into p from pos_internal.manual_payment_policies where business_id=new.business_id;
 perform pos_internal.check_manual_policy_references(new.args,coalesce(p.require_reference,false));
 if p.approval_threshold is not null then
  q:=public.quote_pos_sale(new.args->'p_items',new.branch_id,new.args->>'p_manual_kind',(new.args->>'p_manual_value')::numeric);
  if (q->>'total')::numeric is distinct from (new.args->>'p_expected_total')::numeric then raise exception 'El importe cambió. Actualiza la cotización.';end if;
  if amount>=p.approval_threshold then
   update pos_internal.manual_payment_approvals a set consumed_at=now()
   where a.business_id=new.business_id and a.branch_id=new.branch_id and a.cashier_id=new.user_id and a.operation_id=new.client_operation_id and a.args=new.args
   and a.approved_at>now()-interval '15 minutes' and a.consumed_at is null
   and exists(select 1 from public.profiles x where x.id=a.approved_by and x.business_id=new.business_id and x.active and x.role in ('admin','manager'));
   if not found then raise exception 'Se requiere autorización adicional de otro administrador o gerente' using errcode='42501';end if;
  end if;
 end if;
 return new;
end $$;
create trigger af005_manual_payment_policy before insert on pos_internal.web_sale_recovery for each row execute function pos_internal.enforce_manual_payment_policy();
-- Legacy clients cannot bypass an enabled policy by registering directly.
-- Already prepared journal operations remain recoverable under their original contract.
create function pos_internal.guard_manual_payment_sale() returns trigger
language plpgsql security definer set search_path='' as $$
declare p pos_internal.manual_payment_policies; amount numeric;
begin
 if new.payment_method not in ('card','transfer','mixed') then return new;end if;
 if exists(select 1 from pos_internal.web_sale_recovery j where j.business_id=new.business_id and j.branch_id=new.branch_id and j.user_id=new.user_id and j.client_operation_id=new.client_operation_id
 and j.args->>'p_payment_method'=new.payment_method and (j.args->>'p_expected_total')::numeric=new.total
 and (new.payment_method<>'mixed' or j.args->'p_payments'=new.payment_parts)) then return new;end if;
 select * into p from pos_internal.manual_payment_policies where business_id=new.business_id;
 amount:=coalesce(pos_internal.payment_part(new.payment_method,new.total,new.payment_parts,'card'),0)+coalesce(pos_internal.payment_part(new.payment_method,new.total,new.payment_parts,'transfer'),0);
 if amount>0 and (coalesce(p.require_reference,false) or (p.approval_threshold is not null and amount>=p.approval_threshold)) then
 raise exception 'Usa el flujo actualizado de pago manual con referencia y autorización' using errcode='42501';end if;
 return new;
end $$;
create trigger af005_guard_manual_sale after insert on public.sales for each row execute function pos_internal.guard_manual_payment_sale();
revoke all on function pos_internal.manual_policy_amount(jsonb),pos_internal.check_manual_policy_references(jsonb,boolean),pos_internal.enforce_manual_payment_policy(),pos_internal.guard_manual_payment_sale() from public,anon,authenticated;
revoke all on function public.get_manual_payment_policy(),public.set_manual_payment_policy(boolean,numeric),public.request_manual_payment_approval(jsonb),public.list_manual_payment_approvals(uuid),public.approve_manual_payment(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.get_manual_payment_policy(),public.set_manual_payment_policy(boolean,numeric),public.request_manual_payment_approval(jsonb),public.list_manual_payment_approvals(uuid),public.approve_manual_payment(uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
