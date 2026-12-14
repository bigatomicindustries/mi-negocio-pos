-- Read-only diagnostics for DEV. Do not print secrets or request proofs.
select r.op,r.phase,r.tries,p.order_id,p.payment_id,p.outcome,p.amount,s.number,s.payment_method,s.paid_amount,s.change_due,s.cash_session_id=r.till as original_till,
 s.receipt_snapshot is not null as ticket_snapshot, i.stock,
 (select count(*) from public.sales where client_operation_id=r.op) as sales,
 (select count(*) from public.inventory_movements m join public.sale_items si on si.id=m.reference_id where si.sale_id=s.id and m.movement_type='sale') as movements,
 (select jsonb_agg(jsonb_build_array(m.stock_before,m.quantity,m.stock_after)) from public.inventory_movements m join public.sale_items si on si.id=m.reference_id where si.sale_id=s.id) as delta
 from point_qa.run r join public.pos_point_orders p on p.operation_id=r.op join public.sales s on s.id=r.sale_id
 join public.branch_inventory i on i.branch_id=r.branch and i.product_id=r.product;
select op,at,phase,result from point_qa.events order by at;
begin;
select set_config('request.jwt.claim.sub',cashier::text,true) from point_qa.run;
select public.get_pos_reports((started at time zone 'America/Mexico_City')::date,
  (started at time zone 'America/Mexico_City')::date,branch)->'cash' cash from point_qa.run;
rollback;
