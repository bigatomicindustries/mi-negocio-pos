-- Publish only invalidation counters. The payload contains no product, sale or cash details.
CREATE TABLE public.mobile_sync_revisions (
  topic text PRIMARY KEY,
  revision bigint NOT NULL DEFAULT 1
);
ALTER TABLE public.mobile_sync_revisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mobile_sync_revisions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mobile_sync_revisions TO authenticated;
CREATE POLICY read_mobile_sync_revision ON public.mobile_sync_revisions FOR SELECT TO authenticated
USING (public.is_active_user() AND public.has_operational_subscription() AND (
  topic = 'mobile-catalog:' || public.current_business_id()::text
  OR CASE WHEN topic ~ '^mobile-branch:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN public.has_branch_access(split_part(topic, ':', 2)::uuid) ELSE false END
));
ALTER PUBLICATION supabase_realtime ADD TABLE public.mobile_sync_revisions;

CREATE OR REPLACE FUNCTION public.notify_mobile_sync_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  previous_scope text;
  current_scope text;
BEGIN
  IF TG_OP <> 'INSERT' THEN previous_scope := to_jsonb(OLD)->>TG_ARGV[0]; END IF;
  IF TG_OP <> 'DELETE' THEN current_scope := to_jsonb(NEW)->>TG_ARGV[0]; END IF;
  INSERT INTO public.mobile_sync_revisions(topic)
    SELECT DISTINCT TG_ARGV[1] || scope FROM unnest(ARRAY[previous_scope,current_scope]) scope
    WHERE scope IS NOT NULL ORDER BY 1
    ON CONFLICT (topic) DO UPDATE SET revision = mobile_sync_revisions.revision + 1;
  RETURN NULL;
END;
$$;
DROP POLICY mobile_sync_notifications ON realtime.messages;
