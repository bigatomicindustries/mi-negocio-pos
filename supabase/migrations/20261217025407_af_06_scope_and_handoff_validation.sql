CREATE OR REPLACE FUNCTION public.get_sale_draft_book(p_branch uuid, p_scope text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE b uuid:=pos_internal.draft_scope(p_branch); u uuid:=auth.uid(); r pos_internal.sale_draft_books;
BEGIN
 IF p_scope IS DISTINCT FROM (b::text||':'||u::text||':'||p_branch::text) THEN RAISE EXCEPTION 'La sesión del cajero cambió' USING ERRCODE='42501'; END IF;
 SELECT * INTO r FROM pos_internal.sale_draft_books WHERE business_id=b AND cashier_id=u AND branch_id=p_branch;
 RETURN jsonb_build_object('revision',coalesce(r.revision,0),'book',coalesce(r.book,'{"version":1,"active":null,"waiting":[]}'::jsonb),'updated_at',r.updated_at);
END $function$;
CREATE OR REPLACE FUNCTION public.save_sale_draft_book(p_branch uuid, p_revision bigint, p_book jsonb, p_import boolean, p_scope text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE b uuid:=pos_internal.draft_scope(p_branch); u uuid:=auth.uid(); r pos_internal.sale_draft_books; d jsonb; did uuid; next_book jsonb:=p_book; known pos_internal.sale_draft_ids; blocked boolean;
BEGIN
 IF p_scope IS DISTINCT FROM (b::text||':'||u::text||':'||p_branch::text) THEN RAISE EXCEPTION 'La sesión del cajero cambió' USING ERRCODE='42501'; END IF;
 PERFORM pos_internal.validate_draft_book(p_book);
 PERFORM pos_internal.draft_book_lock(b,u,p_branch);
 INSERT INTO pos_internal.sale_draft_books(business_id,cashier_id,branch_id) VALUES(b,u,p_branch) ON CONFLICT DO NOTHING;
 SELECT * INTO STRICT r FROM pos_internal.sale_draft_books WHERE business_id=b AND cashier_id=u AND branch_id=p_branch FOR UPDATE;
 IF p_import IS TRUE THEN
   -- Legacy import is additive, idempotent, and cannot restore discarded or charged UUIDs.
   next_book:=r.book;
   FOR d IN SELECT p_book->'active' WHERE jsonb_typeof(p_book->'active')='object' UNION ALL SELECT value FROM jsonb_array_elements(p_book->'waiting') LOOP
    did:=(d->>'id')::uuid;
    IF EXISTS(SELECT 1 FROM pos_internal.sale_draft_ids WHERE business_id=b AND id=did)
     OR EXISTS(SELECT 1 FROM pos_internal.web_sale_recovery WHERE business_id=b AND client_operation_id=did)
     OR EXISTS(SELECT 1 FROM pos_internal.web_sale_operations WHERE business_id=b AND client_operation_id=did)
     OR EXISTS(SELECT 1 FROM public.pos_payment_requests WHERE business_id=b AND operation_id=did)
     OR EXISTS(SELECT 1 FROM pos_internal.checkout_abandoned_intents WHERE business_id=b AND operation_id=did) THEN CONTINUE; END IF;
    IF d=p_book->'active' AND next_book->'active'='null'::jsonb THEN next_book:=jsonb_set(next_book,'{active}',d);
    ELSE next_book:=jsonb_set(next_book,'{waiting}',(next_book->'waiting')||jsonb_build_array(d)); END IF;
   END LOOP;
   PERFORM pos_internal.validate_draft_book(next_book);
 ELSIF p_revision IS DISTINCT FROM r.revision AND p_book IS DISTINCT FROM r.book THEN
   RAISE EXCEPTION 'Los borradores cambiaron en otro dispositivo. Actualiza antes de continuar.' USING ERRCODE='40001';
 END IF;
 IF next_book=r.book THEN RETURN jsonb_build_object('revision',r.revision,'book',r.book,'updated_at',r.updated_at); END IF;
 FOR d IN SELECT * FROM pos_internal.draft_entries(next_book) LOOP
   did:=(d->>'id')::uuid;
   INSERT INTO pos_internal.sale_draft_ids(business_id,id,cashier_id,branch_id,state) VALUES(b,did,u,p_branch,'draft') ON CONFLICT DO NOTHING;
   SELECT * INTO STRICT known FROM pos_internal.sale_draft_ids WHERE business_id=b AND id=did;
   IF known.cashier_id<>u OR known.branch_id<>p_branch OR known.state<>'draft'
      OR EXISTS(SELECT 1 FROM pos_internal.web_sale_recovery WHERE business_id=b AND client_operation_id=did)
      OR EXISTS(SELECT 1 FROM pos_internal.web_sale_operations WHERE business_id=b AND client_operation_id=did)
      OR EXISTS(SELECT 1 FROM public.pos_payment_requests WHERE business_id=b AND operation_id=did)
      OR EXISTS(SELECT 1 FROM pos_internal.checkout_abandoned_intents WHERE business_id=b AND operation_id=did)
   THEN RAISE EXCEPTION 'Un borrador ya fue retirado o pertenece a otra operación' USING ERRCODE='40001'; END IF;
   UPDATE pos_internal.sale_draft_ids SET updated_at=now() WHERE business_id=b AND id=did
     AND NOT EXISTS(SELECT 1 FROM pos_internal.draft_entries(r.book) old WHERE old=d);
 END LOOP;
 UPDATE pos_internal.sale_draft_ids s SET state='discarded',updated_at=now()
 WHERE s.business_id=b AND s.cashier_id=u AND s.branch_id=p_branch AND s.state='draft'
 AND NOT EXISTS(SELECT 1 FROM pos_internal.draft_entries(next_book) x WHERE (x->>'id')::uuid=s.id);
 UPDATE pos_internal.sale_draft_books SET book=next_book,revision=revision+1,updated_at=now()
 WHERE business_id=b AND cashier_id=u AND branch_id=p_branch RETURNING * INTO r;
 RETURN jsonb_build_object('revision',r.revision,'book',r.book,'updated_at',r.updated_at);
END $function$;
CREATE OR REPLACE FUNCTION pos_internal.handoff_sale_draft(b uuid, u uuid, br uuid, op uuid, items jsonb, channel text, manual_kind text, manual_value numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r pos_internal.sale_draft_books; known pos_internal.sale_draft_ids; a jsonb; expected_kind text; expected_value numeric; raw_value text; item jsonb;
BEGIN
 PERFORM pos_internal.draft_book_lock(b,u,br);
 SELECT * INTO known FROM pos_internal.sale_draft_ids WHERE business_id=b AND id=op;
 IF NOT FOUND THEN RETURN; END IF; -- backward compatible with unimported legacy operations
 IF known.cashier_id<>u OR known.branch_id<>br OR known.state<>'draft' THEN
   RAISE EXCEPTION 'El borrador ya fue retirado o tomado por otro cobro' USING ERRCODE='40001'; END IF;
 SELECT * INTO STRICT r FROM pos_internal.sale_draft_books WHERE business_id=b AND cashier_id=u AND branch_id=br FOR UPDATE;
 a:=r.book->'active';
 IF a->>'id' IS DISTINCT FROM op::text OR
 (SELECT jsonb_object_agg(x->>'id',(x->>'quantity')::numeric) FROM jsonb_array_elements(a->'cart') x)
 IS DISTINCT FROM (SELECT jsonb_object_agg(x->>'product_id',(x->>'quantity')::numeric) FROM jsonb_array_elements(items) x)
 THEN RAISE EXCEPTION 'El carrito cambió en otro dispositivo. Verifica antes de cobrar.' USING ERRCODE='40001'; END IF;
 -- Protect the exact last synchronized discount and editable weight text too.
 FOR item IN SELECT value FROM jsonb_array_elements(a->'cart') LOOP
  IF item ? 'quantityDraft' THEN
   IF coalesce(item->>'quantityDraft','') !~ '^[0-9]*[.]?[0-9]{0,3}$' OR coalesce(item->>'quantityDraft','') IN ('','.') THEN
    RAISE EXCEPTION 'La cantidad del borrador cambió o es inválida' USING ERRCODE='40001';
   END IF;
   IF (item->>'quantityDraft')::numeric<>(item->>'quantity')::numeric THEN
    RAISE EXCEPTION 'La cantidad del borrador cambió o es inválida' USING ERRCODE='40001';
   END IF;
  END IF;
 END LOOP;
 IF public.has_role(array['admin','manager']) THEN
  raw_value:=btrim(a->>'manualValue');
  IF raw_value<>'' THEN
   BEGIN expected_value:=raw_value::numeric; EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
     RAISE EXCEPTION 'Descuento del borrador inválido' USING ERRCODE='40001'; END;
   IF expected_value<0 OR expected_value>99999999 OR (a->>'manualKind'='percent' AND expected_value>100) THEN
     RAISE EXCEPTION 'Descuento del borrador inválido' USING ERRCODE='40001'; END IF;
   IF expected_value>0 THEN expected_kind:=a->>'manualKind'; ELSE expected_value:=NULL; END IF;
  END IF;
 END IF;
 IF expected_kind IS DISTINCT FROM manual_kind OR expected_value IS DISTINCT FROM manual_value THEN
   RAISE EXCEPTION 'El descuento cambió en otro dispositivo' USING ERRCODE='40001'; END IF;
 UPDATE pos_internal.sale_draft_books SET book=jsonb_set(book,'{active}','null'::jsonb),revision=revision+1,updated_at=now()
 WHERE business_id=b AND cashier_id=u AND branch_id=br;
 UPDATE pos_internal.sale_draft_ids SET state=channel,updated_at=now() WHERE business_id=b AND id=op;
END $function$;
CREATE OR REPLACE FUNCTION pos_internal.handoff_sale_draft_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF TG_TABLE_NAME='web_sale_recovery' THEN
  PERFORM pos_internal.handoff_sale_draft(NEW.business_id,NEW.user_id,NEW.branch_id,NEW.client_operation_id,NEW.args->'p_items','sale',NEW.args->>'p_manual_kind',(NEW.args->>'p_manual_value')::numeric);
 ELSE
  PERFORM pos_internal.handoff_sale_draft(NEW.business_id,NEW.seller_id,NEW.branch_id,NEW.operation_id,NEW.input->'items','link',NEW.input->>'kind',(NEW.input->>'value')::numeric);
 END IF;
 RETURN NEW;
END $function$;
DROP FUNCTION public.get_sale_draft_book(uuid);
DROP FUNCTION public.save_sale_draft_book(uuid,bigint,jsonb,boolean);
DROP FUNCTION pos_internal.handoff_sale_draft(uuid,uuid,uuid,uuid,jsonb,text);
REVOKE ALL ON FUNCTION public.get_sale_draft_book(uuid,text),public.save_sale_draft_book(uuid,bigint,jsonb,boolean,text),pos_internal.handoff_sale_draft(uuid,uuid,uuid,uuid,jsonb,text,text,numeric) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.get_sale_draft_book(uuid,text),public.save_sale_draft_book(uuid,bigint,jsonb,boolean,text) TO authenticated;
NOTIFY pgrst,'reload schema';
