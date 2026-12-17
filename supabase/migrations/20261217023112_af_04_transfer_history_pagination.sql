-- AF-04: server-side history, bounded page and literal filters, respecting existing RLS.
CREATE INDEX IF NOT EXISTS af04_transfer_source_history ON public.inventory_transfers (business_id,source_branch_id,sent_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS af04_transfer_destination_history ON public.inventory_transfers (business_id,destination_branch_id,sent_at DESC,id DESC);
CREATE OR REPLACE FUNCTION public.list_inventory_transfer_history(
 p_branch_id uuid,p_folio text DEFAULT NULL,p_from date DEFAULT NULL,p_to date DEFAULT NULL,
 p_product text DEFAULT NULL,p_counterparty uuid DEFAULT NULL,p_status text DEFAULT NULL,
 p_offset integer DEFAULT 0,p_limit integer DEFAULT 25
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE b uuid:=public.current_business_id(); result jsonb; v_folio text:=lower(btrim(coalesce(p_folio,''))); v_product text:=lower(btrim(coalesce(p_product,'')));
BEGIN
 IF auth.uid() IS NULL OR b IS NULL OR public.is_active_user() IS NOT TRUE OR public.has_role(array['admin']) IS NOT TRUE
 OR public.has_branch_history_access(p_branch_id) IS NOT TRUE THEN
   RAISE EXCEPTION 'Sin permiso para consultar transferencias' USING ERRCODE='42501';
 END IF;
 IF p_offset IS NULL OR p_offset<0 OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50
 OR length(v_folio)>100 OR length(v_product)>200 OR (p_from IS NOT NULL AND p_to IS NOT NULL AND p_to<p_from)
 OR (p_status IS NOT NULL AND p_status NOT IN ('in_transit','received','cancelled')) THEN
   RAISE EXCEPTION 'Filtros o página inválidos' USING ERRCODE='22023';
 END IF;
 WITH scoped AS NOT MATERIALIZED (
  SELECT t.*,CASE WHEN t.source_branch_id=p_branch_id THEN t.destination_branch_id ELSE t.source_branch_id END AS counterparty
  FROM public.inventory_transfers t
  WHERE t.business_id=b AND (t.source_branch_id=p_branch_id OR t.destination_branch_id=p_branch_id)
 ), filtered AS MATERIALIZED (
  SELECT t.* FROM scoped t
  WHERE (v_folio='' OR strpos(t.id::text,v_folio)>0)
    AND (p_from IS NULL OR t.sent_at>=p_from::timestamp AT TIME ZONE 'America/Mexico_City')
    AND (p_to IS NULL OR t.sent_at<(p_to+1)::timestamp AT TIME ZONE 'America/Mexico_City')
    AND (p_counterparty IS NULL OR t.counterparty=p_counterparty)
    AND (p_status IS NULL OR t.status=p_status)
    AND (v_product='' OR EXISTS(SELECT 1 FROM public.inventory_transfer_items i
      LEFT JOIN public.products p ON p.id=i.product_id AND p.business_id=b
      WHERE i.transfer_id=t.id AND (strpos(lower(i.product_name),v_product)>0 OR strpos(i.product_id::text,v_product)>0
        OR strpos(lower(coalesce(p.barcode,'')),v_product)>0 OR strpos(lower(coalesce(p.name,'')),v_product)>0)))
 ), page AS (
  SELECT * FROM filtered ORDER BY sent_at DESC,id DESC OFFSET p_offset LIMIT p_limit
 ), rows AS (
  SELECT t.id,t.source_branch_id,t.destination_branch_id,t.status,t.note,t.sent_at,t.received_at,
    CASE WHEN src.id IS NOT NULL THEN jsonb_build_object('name',src.name) END AS source_branch,
    CASE WHEN dst.id IS NOT NULL THEN jsonb_build_object('name',dst.name) END AS destination_branch,
    coalesce((SELECT jsonb_agg(jsonb_build_object('product_id',i.product_id,'product_name',i.product_name,'sale_unit',i.sale_unit,'quantity',i.quantity) ORDER BY i.product_name,i.product_id)
      FROM public.inventory_transfer_items i WHERE i.transfer_id=t.id),'[]'::jsonb) AS items
  FROM page t LEFT JOIN public.branches src ON src.id=t.source_branch_id AND src.business_id=b
  LEFT JOIN public.branches dst ON dst.id=t.destination_branch_id AND dst.business_id=b
 ), counterparties AS (
  SELECT x.counterparty id,coalesce(br.name,'Sucursal '||left(x.counterparty::text,8)) name
  FROM (SELECT DISTINCT counterparty FROM scoped) x LEFT JOIN public.branches br ON br.id=x.counterparty AND br.business_id=b
 )
 SELECT jsonb_build_object('rows',coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.sent_at DESC,r.id DESC) FROM rows r),'[]'::jsonb),
 'total',(SELECT count(*) FROM filtered),'branches',coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.name,c.id) FROM counterparties c),'[]'::jsonb)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.list_inventory_transfer_history(uuid,text,date,date,text,uuid,text,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.list_inventory_transfer_history(uuid,text,date,date,text,uuid,text,integer,integer) TO authenticated;
NOTIFY pgrst,'reload schema';
