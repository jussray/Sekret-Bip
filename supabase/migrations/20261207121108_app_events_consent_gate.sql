CREATE TABLE public.app_analytics_consent (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  granted_at timestamptz,
  revoked_at timestamptz,
  CHECK (revoked_at IS NULL OR granted_at IS NOT NULL)
);
ALTER TABLE public.app_analytics_consent ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_analytics_consent FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.app_analytics_consent TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.app_analytics_consent TO service_role;
CREATE POLICY app_analytics_consent_read_own ON public.app_analytics_consent
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
CREATE POLICY app_events_consent_minimized_insert ON public.app_events
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND event_type = 'session_start'
    AND metadata = '{}'::jsonb
    AND EXISTS (
      SELECT 1 FROM public.app_analytics_consent c
      WHERE c.user_id = (SELECT auth.uid())
        AND c.granted_at IS NOT NULL
        AND c.granted_at <= now()
        AND c.revoked_at IS NULL
    )
  );
REVOKE INSERT ON public.app_events FROM anon;
