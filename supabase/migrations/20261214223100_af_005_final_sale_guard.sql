-- The sale RPC first inserts a zero-total header, then sets totals and journal UUID.
-- Validate the final persisted sale at transaction end, not the initial header.
create or replace function pos_internal.guard_manual_payment_sale() returns trigger
language plpgsql security definer set search_path='' as $$
declare p pos_internal.manual_payment_policies; amount numeric; s public.sales;
begin
 select * into s from public.sales where id=new.id;
 if not found or s.payment_method not in ('card','transfer','mixed') then return new;end if;
 select * into p from pos_internal.manual_payment_policies where business_id=s.business_id;
 if not coalesce(p.require_reference,false) and p.approval_threshold is null then return new;end if;
 if exists(select 1 from pos_internal.web_sale_recovery j where j.business_id=s.business_id and j.branch_id=s.branch_id and j.user_id=s.user_id and j.client_operation_id=s.client_operation_id
 and j.args->>'p_payment_method'=s.payment_method and (j.args->>'p_expected_total')::numeric=s.total
 and (s.payment_method<>'mixed' or j.args->'p_payments'=s.payment_parts)
 and j.status in ('pending','committed')
 and exists(select 1 from pos_internal.web_sale_operations o where o.business_id=j.business_id and o.client_operation_id=j.client_operation_id and o.user_id=j.user_id and o.branch_id=j.branch_id
 and o.request->'items'=j.args->'p_items' and (o.request->>'paid_amount')::numeric=(j.args->>'p_paid_amount')::numeric
 and o.request->>'payment_method'=j.args->>'p_payment_method'
 and (o.request->>'expected_total')::numeric=(j.args->>'p_expected_total')::numeric
 and (o.request->>'manual_kind') is not distinct from (j.args->>'p_manual_kind')
 and (o.request->>'manual_value')::numeric is not distinct from (j.args->>'p_manual_value')::numeric)) then return new;end if;
 -- Integrated Point has its own server verification; it is not a manual tender.
 if exists(select 1 from public.pos_point_orders o where o.business_id=s.business_id and o.operation_id=s.client_operation_id and o.branch_id=s.branch_id and o.cashier_id=s.user_id) then return new;end if;
 amount:=coalesce(pos_internal.payment_part(s.payment_method,s.total,s.payment_parts,'card'),0)+coalesce(pos_internal.payment_part(s.payment_method,s.total,s.payment_parts,'transfer'),0);
 if amount>0 and (coalesce(p.require_reference,false) or (p.approval_threshold is not null and amount>=p.approval_threshold)) then
 raise exception 'Usa el flujo actualizado de pago manual con referencia y autorización' using errcode='42501';end if;
 return new;
end $$;
drop trigger af005_guard_manual_sale on public.sales;
create constraint trigger af005_guard_manual_sale after insert on public.sales deferrable initially deferred for each row execute function pos_internal.guard_manual_payment_sale();
revoke all on function pos_internal.guard_manual_payment_sale() from public,anon,authenticated;
