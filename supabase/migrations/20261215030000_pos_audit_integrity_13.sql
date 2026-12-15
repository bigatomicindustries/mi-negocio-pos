-- Track cost provenance from this release forward. Never infer old costs from a sale.
create table pos_internal.purchase_cost_history (
  item_id uuid primary key references public.purchase_items(id) on delete cascade,
  product_id uuid not null,
  prior_item uuid references public.purchase_items(id) on delete set null,
  prior_cost numeric,
  is_current boolean not null default false
);
create unique index purchase_cost_current on pos_internal.purchase_cost_history(product_id) where is_current;
create index purchase_cost_prior on pos_internal.purchase_cost_history(prior_item);
alter table pos_internal.purchase_cost_history enable row level security;
revoke all on pos_internal.purchase_cost_history from public,anon,authenticated;

create function pos_internal.guard_product_history() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.sale_unit is distinct from old.sale_unit and (
    exists(select 1 from public.sale_items si where si.business_id=old.business_id and si.product_id=old.id
      and coalesce(si.sale_unit,old.sale_unit) is distinct from new.sale_unit
      and si.quantity>coalesce((select sum(ri.quantity) from public.sale_return_items ri where ri.sale_item_id=si.id),0))
    or exists(select 1 from public.purchase_items pi join public.purchases p on p.id=pi.purchase_id and p.business_id=pi.business_id
      where pi.business_id=old.business_id and pi.product_id=old.id and p.status='completed'
      and pi.quantity>coalesce((select sum(ri.quantity) from public.purchase_return_items ri where ri.purchase_item_id=pi.id),0))
  ) then
    raise exception 'Hay ventas o compras pendientes de devolución en la unidad anterior. Crea otro producto para usar otra unidad.';
  end if;
  if new.cost_price is distinct from old.cost_price then
    update pos_internal.purchase_cost_history set is_current=false where product_id=old.id and is_current;
  end if;
  return new;
end;
$$;
revoke all on function pos_internal.guard_product_history() from public,anon,authenticated;
create trigger guard_product_history before update of cost_price,sale_unit on public.products
for each row execute function pos_internal.guard_product_history();

create function pos_internal.reverse_purchase_cost(p_purchase uuid, b uuid) returns void
language plpgsql set search_path='' as $$
declare r record;
begin
  for r in
    select h.*,pi.unit_cost from public.purchase_items pi join pos_internal.purchase_cost_history h on h.item_id=pi.id
    where pi.purchase_id=p_purchase and pi.business_id=b order by h.product_id
  loop
    if r.is_current then
      update pos_internal.purchase_cost_history set is_current=false where item_id=r.item_id;
      update public.products set cost_price=r.prior_cost,updated_at=now()
        where business_id=b and id=r.product_id and cost_price is not distinct from r.unit_cost;
      if found then
        update pos_internal.purchase_cost_history set is_current=true where item_id=r.prior_item and product_id=r.product_id;
      end if;
    end if;
    -- A later purchase superseded this one. Skip the cancelled cost on a future undo.
    update pos_internal.purchase_cost_history set prior_cost=r.prior_cost,prior_item=r.prior_item where prior_item=r.item_id;
  end loop;
end;
$$;
revoke all on function pos_internal.reverse_purchase_cost(uuid,uuid) from public,anon,authenticated;

-- Round the running total, not each independent return. Also cap legacy overpayments.
create function pos_internal.supplier_refund(b uuid, item uuid, qty numeric) returns numeric
language sql stable set search_path='' as $$
  select greatest(0,least(pi.subtotal-used.amount,
    round(pi.subtotal*(used.quantity+qty)/pi.quantity,2)-used.amount))
  from public.purchase_items pi cross join lateral (
    select coalesce(sum(ri.subtotal),0) amount,coalesce(sum(ri.quantity),0) quantity
    from public.purchase_return_items ri where ri.purchase_item_id=pi.id and ri.business_id=b
  ) used where pi.id=item and pi.business_id=b
$$;
revoke all on function pos_internal.supplier_refund(uuid,uuid,numeric) from public,anon,authenticated;

-- Retain all existing authorization, operation IDs, locks and RPC signatures.
do $patch$
declare d text;
begin
  d:=pg_get_functiondef('public.register_purchase(text,uuid,text,jsonb,uuid,uuid)'::regprocedure);
  d:=replace(d,$a$into v_product_name
    from public.products
    where id = v_product_id
      and business_id = v_business_id;$a$,$a$into v_product_name
    from public.products
    where id = v_product_id
      and business_id = v_business_id for update;$a$);
  d:=replace(d,'-- El costo continúa siendo global para el negocio.',$a$
    insert into pos_internal.purchase_cost_history(item_id,product_id,prior_cost,prior_item)
    select v_purchase_item_id,p.id,p.cost_price,h.item_id from public.products p
    left join pos_internal.purchase_cost_history h on h.product_id=p.id and h.is_current
    where p.id=v_product_id and p.business_id=v_business_id;
    update pos_internal.purchase_cost_history set is_current=false where product_id=v_product_id and is_current;
$a$);
  d:=replace(d,'-- Movimiento de inventario de la sucursal.',$a$
    update pos_internal.purchase_cost_history set is_current=true where item_id=v_purchase_item_id;
$a$);
  if d not like '%and business_id = v_business_id for update;%' or d not like '%insert into pos_internal.purchase_cost_history%' or d not like '%is_current=true where item_id=v_purchase_item_id%' then raise exception 'Unexpected purchase definition'; end if;
  execute d;

  d:=pg_get_functiondef('public.cancel_purchase(uuid)'::regprocedure);
  d:=replace(d,'if v_item.product_id is null then',$a$
    perform 1 from public.products where id=v_item.product_id and business_id=v_business_id for update;
    if v_item.product_id is null then$a$);
  d:=replace(d,'update public.purchases',$a$perform pos_internal.reverse_purchase_cost(p_purchase_id,v_business_id);
  update public.purchases$a$);
  if d not like '%perform 1 from public.products where id=v_item.product_id%' or d not like '%reverse_purchase_cost%' then raise exception 'Unexpected cancellation definition'; end if;
  execute d;

  d:=pg_get_functiondef('public.quote_purchase_operation(uuid,uuid,jsonb)'::regprocedure);
  d:=replace(d,'subtotal:=round(qty*cost,2);','subtotal:=case when p_purchase_id is null then round(qty*cost,2) else pos_internal.supplier_refund(b,item_id,qty) end;');
  if d not like '%supplier_refund%' then raise exception 'Unexpected purchase quote definition'; end if;
  execute d;
  d:=pg_get_functiondef('public.register_purchase_return(text,uuid,text,jsonb,uuid)'::regprocedure);
  d:=replace(d,'v_subtotal := round(v_quantity * v_unit_cost, 2);','v_subtotal := pos_internal.supplier_refund(v_business_id,v_purchase_item_id,v_quantity);');
  d:=replace(d,'is distinct from round(v_quantity * v_unit_cost,2)','is distinct from v_subtotal');
  if d not like '%supplier_refund%supplier_refund%' or d not like '%is distinct from v_subtotal%is distinct from v_subtotal%' then raise exception 'Unexpected supplier refund definition'; end if;
  execute d;

  d:=pg_get_functiondef('public.get_sale_return_details(uuid)'::regprocedure);
  d:=replace(d,$a$coalesce(pr.sale_unit, 'piece') as sale_unit$a$,$a$coalesce(si.sale_unit, pr.sale_unit, 'piece') as sale_unit$a$);
  if d not like '%coalesce(si.sale_unit, pr.sale_unit%' then raise exception 'Unexpected sale detail definition'; end if;
  execute d;
  d:=pg_get_functiondef('public.quote_sale_return(uuid,jsonb)'::regprocedure);
  d:=replace(d,$a$if v_product_sale_unit = 'piece'$a$,$a$if v_sale_item.sale_unit is not null and v_product_sale_unit is distinct from v_sale_item.sale_unit then
      raise exception 'La unidad del ticket difiere del inventario. Revisa la unidad del producto antes de devolver.';
    end if;
    if v_product_sale_unit = 'piece'$a$);
  if d not like '%La unidad del ticket%' then raise exception 'Unexpected return quote definition'; end if;
  execute d;
end;
$patch$;

-- Drawer movements are attributed to the actual shift. Commercial reversals belong
-- to the original tickets even if returned in a different shift.
CREATE OR REPLACE FUNCTION public.get_pos_cash_summary(p_cash_session_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session public.cash_sessions%rowtype;
  v_business uuid;
  v_sales jsonb;
  v_income numeric;
  v_expense numeric;
  v_cost numeric := 0;
  v_expected numeric;
  v_refunds numeric;
  v_returned_cost numeric := 0;
  v_admin boolean := coalesce(public.has_role(array['admin','manager']),false);
begin
  if auth.uid() is null or not coalesce(public.is_active_user(), false) then
    raise exception 'Usuario no autorizado' using errcode = '42501';
  end if;
  v_business := public.current_business_id();
  select * into v_session from public.cash_sessions
    where id = p_cash_session_id and business_id = v_business;
  if not found or v_session.branch_id is null or not coalesce(public.has_branch_history_access(v_session.branch_id), false) then
    raise exception 'Sesión de caja no autorizada' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'count', count(*), 'income', coalesce(sum(total),0),
    'cash_count', count(*) filter (where pos_internal.payment_part(payment_method,total,payment_parts,'cash')>0 or payment_method='cash'),
    'card_count', count(*) filter (where pos_internal.payment_part(payment_method,total,payment_parts,'card')>0 or payment_method='card'),
    'transfer_count', count(*) filter (where pos_internal.payment_part(payment_method,total,payment_parts,'transfer')>0 or payment_method='transfer'),
    'cash_total', coalesce(sum(pos_internal.payment_part(payment_method,total,payment_parts,'cash')),0),
    'card_total', coalesce(sum(pos_internal.payment_part(payment_method,total,payment_parts,'card')),0),
    'transfer_total', coalesce(sum(pos_internal.payment_part(payment_method,total,payment_parts,'transfer')),0),
    'payment_link_total', coalesce(sum(pos_internal.payment_part(payment_method,total,payment_parts,'payment_link')),0),
    'received', coalesce(sum(pos_internal.payment_part(payment_method,paid_amount,payment_parts,'cash')),0),
    'change', coalesce(sum(change_due) filter (where payment_method='cash'),0),
    'cash_net', coalesce(sum(pos_internal.payment_part(payment_method,coalesce(paid_amount,0)-coalesce(change_due,0),payment_parts,'cash')),0),
    'average_ticket', coalesce(avg(coalesce(total,0)),0)
  ) into v_sales from public.sales
  where cash_session_id=p_cash_session_id and business_id=v_business and branch_id=v_session.branch_id;

  select coalesce(sum(amount) filter (where movement_type='income'),0),
         coalesce(sum(amount) filter (where movement_type='expense'),0)
  into v_income,v_expense from public.cash_movements
  where cash_session_id=p_cash_session_id and business_id=v_business and branch_id=v_session.branch_id;

  select coalesce(sum(r.total),0) into v_refunds
  from public.sales s join public.sale_returns r on r.sale_id=s.id and r.business_id=s.business_id
  where s.cash_session_id=p_cash_session_id and s.business_id=v_business and s.branch_id=v_session.branch_id;

  if v_admin then
    select coalesce(sum(ri.quantity*si.unit_cost),0) into v_returned_cost
    from public.sales s join public.sale_returns r on r.sale_id=s.id and r.business_id=s.business_id
    join public.sale_return_items ri on ri.return_id=r.id
    join public.sale_items si on si.id=ri.sale_item_id and si.sale_id=s.id and si.business_id=s.business_id
    where s.cash_session_id=p_cash_session_id and s.business_id=v_business and s.branch_id=v_session.branch_id;
    select coalesce(sum(si.unit_cost*si.quantity),0) into v_cost
    from public.sale_items si join public.sales s on s.id=si.sale_id and s.business_id=si.business_id
    where s.cash_session_id=p_cash_session_id and s.business_id=v_business and s.branch_id=v_session.branch_id;
  end if;
  v_expected := coalesce(v_session.opening_amount,0)+(v_sales->>'cash_net')::numeric+v_income-v_expense;
  return v_sales || jsonb_build_object('entries',v_income,'expenses',v_expense,'expected',v_expected,
    'refunds',v_refunds,'net_income',(v_sales->>'income')::numeric-v_refunds,
    'cost',v_cost,'returned_cost',v_returned_cost,'net_cost',v_cost-v_returned_cost,
    'profit_before_returns',case when v_admin then (v_sales->>'income')::numeric-v_cost else 0 end,
    'gross_profit',case when v_admin then (v_sales->>'income')::numeric-v_refunds-v_cost+v_returned_cost else 0 end);
end;
$function$;

-- Separate bounded read model. Keep the original sales history RPC compatible.
create function pos_internal.till_history(p_branch_id uuid,p_cash_session_id uuid,p_offset int)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b uuid:=public.current_business_id(); result jsonb;
begin
  if auth.uid() is null or b is null or not coalesce(public.is_active_user(),false)
    or not coalesce(public.has_branch_history_access(p_branch_id),false)
    or not exists(select from public.branches where id=p_branch_id and business_id=b)
    then raise exception 'Sucursal no autorizada' using errcode='42501'; end if;
  if p_offset is null or p_offset<0 then raise exception 'Página inválida'; end if;
  if p_cash_session_id is null then
    with sessions as materialized (select * from public.get_cash_sessions_history(p_branch_id)),
    page as (select * from sessions order by opened_at desc,id limit 20 offset p_offset)
    select jsonb_build_object('total',(select count(*) from sessions),
      'closed',(select count(*) from sessions where status='closed'),
      'current',(select to_jsonb(h) from sessions h where status='open' order by opened_at desc limit 1),
      'rows',coalesce(jsonb_agg(to_jsonb(h)||to_jsonb(t) order by h.opened_at desc,h.id),'[]'::jsonb))
    into result from page h cross join lateral (
      select count(*) as tickets,coalesce(sum(s.total),0) as income from public.sales s
      where s.cash_session_id=h.id and s.branch_id=p_branch_id and s.business_id=b
    ) t;
  else
    if not exists(select from public.cash_sessions where id=p_cash_session_id and branch_id=p_branch_id and business_id=b)
      then raise exception 'Caja no autorizada' using errcode='42501'; end if;
    select jsonb_build_object('summary',public.get_pos_cash_summary(p_cash_session_id),
      'rows',coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc,t.id),'[]'::jsonb))
    into result from (
      select s.id,s.number,s.cash_session_id,s.total,s.discount,s.paid_amount,s.change_due,s.payment_method,
        s.payment_parts,s.created_at,s.user_id,p.full_name as user_name,p.role as user_role
      from public.sales s left join public.profiles p on p.id=s.user_id and p.business_id=b
      where s.cash_session_id=p_cash_session_id and s.branch_id=p_branch_id and s.business_id=b
      order by s.created_at desc,s.id limit 20 offset p_offset
    ) t;
  end if;
  return result;
end;
$$;
-- Resolve the private function at definition time. No schema-wide grants.
create function public.get_pos_till_history(p_branch_id uuid,p_cash_session_id uuid default null,p_offset int default 0)
returns jsonb language sql security invoker set search_path=''
begin atomic
  select pos_internal.till_history(p_branch_id,p_cash_session_id,p_offset);
end;
revoke all on function public.get_pos_till_history(uuid,uuid,int),pos_internal.till_history(uuid,uuid,int) from public,anon;
grant execute on function public.get_pos_till_history(uuid,uuid,int),pos_internal.till_history(uuid,uuid,int) to authenticated;
notify pgrst,'reload schema';
