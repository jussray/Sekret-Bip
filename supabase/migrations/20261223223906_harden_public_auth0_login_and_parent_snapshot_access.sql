-- Reconcile the production parent snapshot and public login access boundary.
-- This records the SQL already applied to the production project on 2026-12-23.
-- Keep this migration in source control so new environments reproduce the same boundary.

ALTER VIEW public.parent_teen_activity_snapshot SET (security_invoker = true);

REVOKE ALL PRIVILEGES ON TABLE public.parent_teen_activity_snapshot FROM anon;
REVOKE ALL PRIVILEGES ON TABLE public.parent_teen_activity_snapshot FROM authenticated;
GRANT SELECT ON TABLE public.parent_teen_activity_snapshot TO authenticated;

ALTER POLICY "teen_activity_summary: teen all"
  ON public.teen_activity_summary
  USING (public.is_non_anonymous_user() AND auth.uid() = user_id)
  WITH CHECK (public.is_non_anonymous_user() AND auth.uid() = user_id);

ALTER POLICY "teen_activity_summary: parent read"
  ON public.teen_activity_summary
  USING (
    public.is_non_anonymous_user()
    AND EXISTS (
      SELECT 1
      FROM public.parent_links pl
      WHERE pl.parent_user_id = auth.uid()
        AND pl.teen_user_id = teen_activity_summary.user_id
        AND pl.status = 'active'
    )
  );

-- The legacy login relation exists in production but is absent from clean rebuilds.
-- Revoke its public-role access when present without making fresh migration replay depend on it.
DO $login_revoke$
BEGIN
  IF to_regclass('public.login') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.login FROM anon, authenticated';
  END IF;
END
$login_revoke$;
