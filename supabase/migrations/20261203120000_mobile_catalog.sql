-- The route resolves the device from its short-lived session.
CREATE FUNCTION public.mobile_device_catalog(p_device_id uuid, p_link_product uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  shop uuid;
  branch uuid;
  payload jsonb;
BEGIN
  SELECT d.business_id, d.branch_id INTO shop, branch
  FROM public.pos_devices d
  JOIN public.businesses b ON b.id = d.business_id AND b.active
  JOIN public.branches s ON s.id = d.branch_id AND s.business_id = b.id AND s.active
  WHERE d.id = p_device_id AND d.status = 'active' AND d.revoked_at IS NULL
    AND d.linked_at IS NOT NULL FOR SHARE OF d, b, s;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;

  IF p_link_product IS NOT NULL THEN
    PERFORM 1 FROM public.branch_inventory i JOIN public.products p
      ON p.id = i.product_id AND p.business_id = i.business_id
      WHERE i.business_id = shop AND i.branch_id = branch AND p.id = p_link_product
      FOR SHARE OF i, p;
    IF NOT FOUND THEN RAISE no_data_found; END IF;
    INSERT INTO public.pos_mobile_product_links(device_id, business_id, product_id, local_product_id)
      VALUES (p_device_id, shop, p_link_product, p_link_product::text)
      ON CONFLICT (device_id, local_product_id) DO NOTHING;
    IF NOT EXISTS (SELECT 1 FROM public.pos_mobile_product_links l
      WHERE l.device_id = p_device_id AND l.business_id = shop AND l.product_id = p_link_product
        AND l.local_product_id = p_link_product::text)
      OR EXISTS (SELECT 1 FROM public.pos_mobile_product_links l
        WHERE l.device_id = p_device_id AND l.business_id = shop AND l.product_id = p_link_product
          AND l.local_product_id <> p_link_product::text)
      THEN RAISE unique_violation; END IF;
    RETURN jsonb_build_object('productId', p_link_product, 'localProductId', p_link_product);
  END IF;

  SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.id), '[]'::jsonb) INTO payload FROM (
    SELECT p.id, l.local_product_id, p.name, p.barcode, p.sale_price, p.cost_price,
      i.stock, i.minimum_stock, p.sale_unit AS unit, p.created_at,
      greatest(p.updated_at, i.updated_at) AS updated_at
    FROM public.branch_inventory i JOIN public.products p
      ON p.id = i.product_id AND p.business_id = i.business_id
    LEFT JOIN public.pos_mobile_product_links l ON l.device_id = p_device_id
      AND l.business_id = shop AND l.product_id = p.id
    WHERE i.business_id = shop AND i.branch_id = branch ORDER BY p.id LIMIT 50001
  ) c;
  IF jsonb_array_length(payload) > 50000 THEN RAISE program_limit_exceeded; END IF;
  RETURN jsonb_build_object('deviceId',p_device_id,'businessId',shop,'branchId',branch,'products',payload);
END;
$$;
REVOKE ALL ON FUNCTION public.mobile_device_catalog(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mobile_device_catalog(uuid,uuid) TO service_role;
