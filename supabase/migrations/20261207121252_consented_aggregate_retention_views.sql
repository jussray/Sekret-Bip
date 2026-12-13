CREATE OR REPLACE VIEW public.v_d7_retention WITH (security_invoker = false) AS
WITH cohort AS (
 SELECT u.id, u.created_at AS signup_date, c.granted_at
 FROM auth.users u JOIN public.app_analytics_consent c ON c.user_id=u.id
 WHERE u.created_at >= now()-interval '30 days' AND u.created_at <= now()-interval '7 days'
 AND c.granted_at <= u.created_at + interval '1 day' AND c.revoked_at IS NULL
), stats AS (
 SELECT count(*) AS n, count(*) FILTER (WHERE EXISTS (
 SELECT 1 FROM public.app_events e WHERE e.user_id=c.id AND e.event_type='session_start'
 AND e.metadata='{}'::jsonb AND e.created_at >= c.granted_at
 AND e.created_at > c.signup_date+interval '1 day' AND e.created_at <= c.signup_date+interval '7 days'
 )) AS returned FROM cohort c
)
SELECT CASE WHEN n>=10 THEN round(100.0*returned/nullif(n,0),1)::double precision END AS d7_retention_pct,
 CASE WHEN n>=10 THEN n END AS cohort_size FROM stats;

CREATE OR REPLACE VIEW public.v_d30_retention WITH (security_invoker = false) AS
WITH cohort AS (
 SELECT u.id, u.created_at AS signup_date, c.granted_at
 FROM auth.users u JOIN public.app_analytics_consent c ON c.user_id=u.id
 WHERE u.created_at >= now()-interval '60 days' AND u.created_at <= now()-interval '30 days'
 AND c.granted_at <= u.created_at + interval '1 day' AND c.revoked_at IS NULL
), stats AS (
 SELECT count(*) AS n, count(*) FILTER (WHERE EXISTS (
 SELECT 1 FROM public.app_events e WHERE e.user_id=c.id AND e.event_type='session_start'
 AND e.metadata='{}'::jsonb AND e.created_at >= c.granted_at
 AND e.created_at > c.signup_date+interval '1 day' AND e.created_at <= c.signup_date+interval '30 days'
 )) AS retained FROM cohort c
)
SELECT CASE WHEN n>=10 THEN n END AS cohort_size,
 CASE WHEN n>=10 THEN retained END AS retained,
 CASE WHEN n>=10 THEN round(100.0*retained/nullif(n,0),1) END AS d30_retention_pct FROM stats;

CREATE OR REPLACE VIEW public.v_wau_trend WITH (security_invoker = true) AS
SELECT date_trunc('week',e.created_at,'UTC') AS week_start, count(distinct e.user_id) AS wau,
 count(*) AS total_events
FROM public.app_events e JOIN public.app_analytics_consent c ON c.user_id=e.user_id
WHERE e.event_type='session_start' AND e.metadata='{}'::jsonb
AND c.revoked_at IS NULL AND e.created_at>=c.granted_at
AND e.created_at>=now()-interval '12 weeks' AND e.created_at<=now()
GROUP BY 1 HAVING count(distinct e.user_id)>=10;
REVOKE ALL ON public.v_d7_retention, public.v_d30_retention, public.v_wau_trend FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_d7_retention, public.v_d30_retention, public.v_wau_trend TO service_role;
