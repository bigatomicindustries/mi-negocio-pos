-- Read-only summaries; keep the existing transactional close_cash_session unchanged.
create or replace function public.get_pos_cash_summary(p_cash_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_session public.cash_sessions%rowtype;
  v_business uuid;
  v_sales jsonb;
  v_income numeric;
  v_expense numeric;
  v_cost numeric := 0;
  v_expected numeric;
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
    'cash_count', count(*) filter (where payment_method='cash'),
    'card_count', count(*) filter (where payment_method='card'),
    'transfer_count', count(*) filter (where payment_method='transfer'),
    'cash_total', coalesce(sum(total) filter (where payment_method='cash'),0),
    'card_total', coalesce(sum(total) filter (where payment_method='card'),0),
    'transfer_total', coalesce(sum(total) filter (where payment_method='transfer'),0),
    'received', coalesce(sum(paid_amount) filter (where payment_method='cash'),0),
    'change', coalesce(sum(change_due) filter (where payment_method='cash'),0),
    'cash_net', coalesce(sum(coalesce(paid_amount,0)-coalesce(change_due,0)) filter (where payment_method='cash'),0),
    'average_ticket', coalesce(avg(coalesce(total,0)),0)
  ) into v_sales from public.sales
  where cash_session_id=p_cash_session_id and business_id=v_business and branch_id=v_session.branch_id;

  select coalesce(sum(amount) filter (where movement_type='income'),0),
         coalesce(sum(amount) filter (where movement_type='expense'),0)
  into v_income,v_expense from public.cash_movements
  where cash_session_id=p_cash_session_id and business_id=v_business and branch_id=v_session.branch_id;

  if coalesce(public.has_role(array['admin','manager']),false) then
    select coalesce(sum(si.unit_cost*si.quantity),0) into v_cost
    from public.sale_items si join public.sales s on s.id=si.sale_id and s.business_id=si.business_id
    where s.cash_session_id=p_cash_session_id and s.business_id=v_business and s.branch_id=v_session.branch_id;
  end if;
  v_expected := coalesce(v_session.opening_amount,0)+(v_sales->>'cash_net')::numeric+v_income-v_expense;
  return v_sales || jsonb_build_object('entries',v_income,'expenses',v_expense,'expected',v_expected,
    'cost',v_cost,'gross_profit',case when coalesce(public.has_role(array['admin','manager']),false) then (v_sales->>'income')::numeric-v_cost else 0 end);
end;
$$;
revoke all on function public.get_pos_cash_summary(uuid) from public, anon;
grant execute on function public.get_pos_cash_summary(uuid) to authenticated;

create or replace function public.get_pos_inventory_summary(p_branch_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_summary jsonb;
  v_value numeric := 0;
begin
  if auth.uid() is null or not coalesce(public.is_active_user(),false) or not coalesce(public.has_branch_access(p_branch_id),false) then
    raise exception 'Sucursal no autorizada' using errcode = '42501';
  end if;
  select jsonb_build_object('count',count(*),
    'pieces',coalesce(sum(b.stock) filter (where coalesce(p.sale_unit,'piece')<>'kg'),0),
    'kg',coalesce(sum(b.stock) filter (where p.sale_unit='kg'),0),
    'low_stock',count(*) filter (where b.stock<=b.minimum_stock))
  into v_summary from public.branch_inventory b join public.products p on p.id=b.product_id and p.business_id=b.business_id
  where b.branch_id=p_branch_id and b.business_id=public.current_business_id();
  if coalesce(public.has_role(array['admin','manager']),false) then
    select coalesce(sum(b.stock*c.cost_price),0) into v_value
    from public.branch_inventory b join public.products p on p.id=b.product_id and p.business_id=b.business_id
    join public.get_product_costs() c on c.id=p.id
    where b.branch_id=p_branch_id and b.business_id=public.current_business_id();
  end if;
  return v_summary || jsonb_build_object('value',v_value);
end;
$$;
revoke all on function public.get_pos_inventory_summary(uuid) from public, anon;
grant execute on function public.get_pos_inventory_summary(uuid) to authenticated;
