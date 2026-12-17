-- AF-06: private, revisioned cart book per cashier and branch.
CREATE TABLE pos_internal.sale_draft_books (
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE RESTRICT,
 cashier_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
 branch_id uuid NOT NULL REFERENCES public.branches(id) ON DELETE RESTRICT,
 revision bigint NOT NULL DEFAULT 0,
 book jsonb NOT NULL DEFAULT '{"version":1,"active":null,"waiting":[]}',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(business_id,cashier_id,branch_id)
);
CREATE TABLE pos_internal.sale_draft_ids (
 business_id uuid NOT NULL, id uuid NOT NULL, cashier_id uuid NOT NULL, branch_id uuid NOT NULL,
 state text NOT NULL CHECK(state IN ('draft','discarded','sale','link')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(business_id,id),
 FOREIGN KEY(business_id,cashier_id,branch_id) REFERENCES pos_internal.sale_draft_books(business_id,cashier_id,branch_id) ON DELETE RESTRICT
);
ALTER TABLE pos_internal.sale_draft_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_internal.sale_draft_ids ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON pos_internal.sale_draft_books,pos_internal.sale_draft_ids FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION pos_internal.draft_scope(br uuid) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE b uuid:=public.current_business_id();
BEGIN
 IF auth.uid() IS NULL OR b IS NULL OR public.is_active_user() IS NOT TRUE OR public.has_role(array['admin','manager','cashier']) IS NOT TRUE
 OR public.has_branch_access(br) IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM public.branches WHERE id=br AND business_id=b AND active)
 THEN RAISE EXCEPTION 'Sin permiso para borradores de esta sucursal' USING ERRCODE='42501'; END IF;
 RETURN b;
END $$;
CREATE FUNCTION pos_internal.draft_book_lock(b uuid,u uuid,br uuid) RETURNS void LANGUAGE sql VOLATILE SET search_path='' AS $$
 SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sale-draft:'||b::text||':'||u::text||':'||br::text,0))
$$;
CREATE FUNCTION pos_internal.draft_entries(p_book jsonb) RETURNS SETOF jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT value FROM jsonb_array_elements(p_book->'waiting')
 UNION ALL SELECT p_book->'active' WHERE jsonb_typeof(p_book->'active')='object'
$$;
CREATE FUNCTION pos_internal.validate_draft_book(p_book jsonb) RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE d jsonb; i jsonb;
BEGIN
 IF jsonb_typeof(p_book) IS DISTINCT FROM 'object' OR p_book->>'version' IS DISTINCT FROM '1'
 OR jsonb_typeof(p_book->'active') NOT IN ('null','object') OR NOT (p_book?'active')
 OR jsonb_typeof(p_book->'waiting') IS DISTINCT FROM 'array' OR pg_column_size(p_book)>2000000 THEN
 RAISE EXCEPTION 'Libro de borradores inválido o demasiado grande' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_book->'waiting')>200 OR (SELECT count(*)<>count(DISTINCT (x->>'id')::uuid) FROM pos_internal.draft_entries(p_book) x) THEN
 RAISE EXCEPTION 'Máximo de 200 ventas en espera o identificadores repetidos' USING ERRCODE='22023'; END IF;
 FOR d IN SELECT * FROM pos_internal.draft_entries(p_book) LOOP
  IF jsonb_typeof(d) IS DISTINCT FROM 'object' OR (d->>'id')::uuid IS NULL OR jsonb_typeof(d->'updatedAt') IS DISTINCT FROM 'number'
  OR (d->>'updatedAt')::numeric NOT BETWEEN 0 AND 4102444800000
  OR coalesce(d->>'manualKind','') NOT IN ('percent','fixed') OR jsonb_typeof(d->'manualValue') IS DISTINCT FROM 'string' OR length(d->>'manualValue')>100
  OR jsonb_typeof(d->'cart') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Borrador inválido' USING ERRCODE='22023'; END IF;
  IF jsonb_array_length(d->'cart') NOT BETWEEN 1 AND 1000 OR (SELECT count(*)<>count(DISTINCT (x->>'id')::uuid) FROM jsonb_array_elements(d->'cart') x) THEN RAISE EXCEPTION 'Partidas de borrador inválidas' USING ERRCODE='22023'; END IF;
  FOR i IN SELECT value FROM jsonb_array_elements(d->'cart') LOOP
   IF (i->>'id')::uuid IS NULL OR jsonb_typeof(i->'name') IS DISTINCT FROM 'string' OR length(i->>'name')>1000
   OR coalesce(jsonb_typeof(i->'barcode'),'missing') NOT IN ('null','string') OR coalesce(i->>'sale_unit','') NOT IN ('kg','piece')
   OR jsonb_typeof(i->'stock') IS DISTINCT FROM 'number' OR (i->>'stock')::numeric<0
   OR jsonb_typeof(i->'minimum_stock') IS DISTINCT FROM 'number'
   OR jsonb_typeof(i->'sale_price') IS DISTINCT FROM 'number' OR (i->>'sale_price')::numeric<0
   OR jsonb_typeof(i->'quantity') IS DISTINCT FROM 'number' OR (i->>'quantity')::numeric<=0
   OR (i?'quantityDraft' AND (jsonb_typeof(i->'quantityDraft') IS DISTINCT FROM 'string' OR length(i->>'quantityDraft')>100))
   THEN RAISE EXCEPTION 'Partida de borrador inválida' USING ERRCODE='22023'; END IF;
  END LOOP;
 END LOOP;
END $$;

CREATE FUNCTION public.get_sale_draft_book(p_branch uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE b uuid:=pos_internal.draft_scope(p_branch); u uuid:=auth.uid(); r pos_internal.sale_draft_books;
BEGIN
 SELECT * INTO r FROM pos_internal.sale_draft_books WHERE business_id=b AND cashier_id=u AND branch_id=p_branch;
 RETURN jsonb_build_object('revision',coalesce(r.revision,0),'book',coalesce(r.book,'{"version":1,"active":null,"waiting":[]}'::jsonb),'updated_at',r.updated_at);
END $$;

CREATE FUNCTION public.save_sale_draft_book(p_branch uuid,p_revision bigint,p_book jsonb,p_import boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b uuid:=pos_internal.draft_scope(p_branch); u uuid:=auth.uid(); r pos_internal.sale_draft_books; d jsonb; did uuid; next_book jsonb:=p_book; known pos_internal.sale_draft_ids; blocked boolean;
BEGIN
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
END $$;

-- The durable journal owns the UUID from the moment it is inserted, not when
-- a browser receives a response. Both checkout channels serialize on one book.
CREATE FUNCTION pos_internal.handoff_sale_draft(b uuid,u uuid,br uuid,op uuid,items jsonb,channel text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r pos_internal.sale_draft_books; known pos_internal.sale_draft_ids; a jsonb;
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
 UPDATE pos_internal.sale_draft_books SET book=jsonb_set(book,'{active}','null'::jsonb),revision=revision+1,updated_at=now()
 WHERE business_id=b AND cashier_id=u AND branch_id=br;
 UPDATE pos_internal.sale_draft_ids SET state=channel,updated_at=now() WHERE business_id=b AND id=op;
END $$;
CREATE FUNCTION pos_internal.handoff_sale_draft_trigger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_TABLE_NAME='web_sale_recovery' THEN
  PERFORM pos_internal.handoff_sale_draft(NEW.business_id,NEW.user_id,NEW.branch_id,NEW.client_operation_id,NEW.args->'p_items','sale');
 ELSE
  PERFORM pos_internal.handoff_sale_draft(NEW.business_id,NEW.seller_id,NEW.branch_id,NEW.operation_id,NEW.input->'items','link');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER af06_handoff_sale_draft BEFORE INSERT ON pos_internal.web_sale_recovery FOR EACH ROW EXECUTE FUNCTION pos_internal.handoff_sale_draft_trigger();
CREATE TRIGGER af06_handoff_link_draft BEFORE INSERT ON public.pos_payment_requests FOR EACH ROW EXECUTE FUNCTION pos_internal.handoff_sale_draft_trigger();
REVOKE ALL ON FUNCTION pos_internal.draft_scope(uuid),pos_internal.draft_book_lock(uuid,uuid,uuid),pos_internal.draft_entries(jsonb),pos_internal.validate_draft_book(jsonb),pos_internal.handoff_sale_draft(uuid,uuid,uuid,uuid,jsonb,text),pos_internal.handoff_sale_draft_trigger() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.get_sale_draft_book(uuid),public.save_sale_draft_book(uuid,bigint,jsonb,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.get_sale_draft_book(uuid),public.save_sale_draft_book(uuid,bigint,jsonb,boolean) TO authenticated;
NOTIFY pgrst,'reload schema';
