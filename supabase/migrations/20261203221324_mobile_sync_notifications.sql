-- The notification is an invalidation only. Clients read data using their normal permissions.
CREATE POLICY mobile_sync_notifications ON realtime.messages FOR SELECT TO authenticated
USING (
  extension = 'broadcast'
  AND public.is_active_user()
  AND public.has_operational_subscription()
  AND (
    realtime.topic() = 'mobile-catalog:' || public.current_business_id()::text
    OR CASE WHEN realtime.topic() ~ '^mobile-branch:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       THEN public.has_branch_access(split_part(realtime.topic(), ':', 2)::uuid)
       ELSE false END
  )
);

CREATE FUNCTION public.notify_mobile_sync_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  scope_column text := TG_ARGV[0];
  prefix text := TG_ARGV[1];
  previous_scope text;
  current_scope text;
BEGIN
  IF TG_OP <> 'INSERT' THEN previous_scope := to_jsonb(OLD)->>scope_column; END IF;
  IF TG_OP <> 'DELETE' THEN current_scope := to_jsonb(NEW)->>scope_column; END IF;
  IF current_scope IS NOT NULL THEN
    PERFORM realtime.send('{}'::jsonb, 'changed', prefix || current_scope, true);
  END IF;
  IF previous_scope IS NOT NULL AND previous_scope IS DISTINCT FROM current_scope THEN
    PERFORM realtime.send('{}'::jsonb, 'changed', prefix || previous_scope, true);
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A notification outage must not roll back a sale. Mobile also polls.
  RAISE WARNING 'Mobile notification unavailable (%)', SQLSTATE;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_mobile_sync_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER notify_mobile_sync AFTER INSERT OR UPDATE OR DELETE ON public.products
FOR EACH ROW EXECUTE FUNCTION public.notify_mobile_sync_change('business_id','mobile-catalog:');
DO $$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['branch_inventory','inventory_movements','cash_movements','pos_mobile_inventory_reconciliations'] LOOP
    EXECUTE format('CREATE TRIGGER notify_mobile_sync AFTER INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.notify_mobile_sync_change(''branch_id'',''mobile-branch:'')', target);
  END LOOP;
END;
$$;
