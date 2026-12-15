-- AF-03 cash: only reclassify a verified historic overage, not new drawer income.
DO $migration$
DECLARE d text; a text:=' SELECT * INTO original FROM public.cash_sessions WHERE id=s.cash_session_id AND business_id=b AND branch_id=p_branch AND status=''closed'' FOR SHARE;'; anchor text:=' IF j.args->>''p_manual_kind'' IS NOT NULL';
BEGIN
 d:=pg_get_functiondef('public.regularize_closed_web_sale(uuid,uuid,integer,text,text,text,boolean)'::regprocedure);
 IF strpos(d,a)=0 OR strpos(d,anchor)=0 THEN RAISE EXCEPTION 'AF03: cash guard anchor missing'; END IF;
 d:=replace(d,a,replace(a,'FOR SHARE','FOR UPDATE'));
 d:=replace(d,anchor,$patch$
 -- Cash already counted in the historical overage must not be recognized twice.
 -- Serializing the original shift prevents two distinct cases claiming its surplus.
 IF v_method='cash' AND amount>greatest(coalesce(original.difference,0),0)-
    coalesce((SELECT sum(r.amount) FROM pos_internal.closed_sale_regularizations r
      WHERE r.business_id=b AND r.original_cash_session_id=original.id AND r.payment_method='cash'),0) THEN
   RAISE EXCEPTION 'El sobrante histórico disponible no cubre este efectivo. Conserva la incidencia para conciliación externa.' USING ERRCODE='22023';
 END IF;
 IF j.args->>'p_manual_kind' IS NOT NULL$patch$);
 EXECUTE d;
END $migration$;

DO $migration$
DECLARE d text; cash_expr text:='(SELECT coalesce(sum(pos_internal.payment_part(payment_method,total,payment_parts,''cash'')),0) FROM sold)'; offset_expr text:='(SELECT coalesce(sum(r.amount),0) FROM pos_internal.closed_sale_regularizations r JOIN sold s ON s.id=r.sale_id WHERE r.payment_method=''cash'')';
BEGIN
 d:=pg_get_functiondef('public.get_pos_reports(date,date,uuid)'::regprocedure);
 IF strpos(d,'''net_cash'','||cash_expr||'+dr.entries-dr.exits')=0 OR strpos(d,'+d.overages')=0 OR strpos(d,'''income_statement'',')=0 THEN RAISE EXCEPTION 'AF03: financial report anchor missing'; END IF;
 d:=replace(d,'''net_cash'','||cash_expr||'+dr.entries-dr.exits','''regularized_cash'','||offset_expr||',''net_cash'','||cash_expr||'-'||offset_expr||'+dr.entries-dr.exits');
 d:=replace(d,'+d.overages','+d.overages-'||offset_expr);
 d:=replace(d,'''income_statement'',','''regularizations'',jsonb_build_object(''count'',(SELECT count(*) FROM pos_internal.closed_sale_regularizations r JOIN sold s ON s.id=r.sale_id),''amount'',(SELECT coalesce(sum(r.amount),0) FROM pos_internal.closed_sale_regularizations r JOIN sold s ON s.id=r.sale_id),''cash_offset'','||offset_expr||'),''income_statement'',');
 d:=replace(d,'''inventory_losses'',l.amount,''cash_shortages'',d.shortages,''cash_overages'',d.overages,','''inventory_losses'',l.amount,''cash_shortages'',d.shortages,''cash_overages'',d.overages,''regularization_cash_offset'','||offset_expr||',');
 EXECUTE d;
END $migration$;
NOTIFY pgrst,'reload schema';
