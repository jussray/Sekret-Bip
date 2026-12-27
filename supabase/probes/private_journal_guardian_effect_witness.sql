-- Read-only catalog witness. No application rows, mutations, or role changes.
-- Preserve the exact history witness; this probe does not authorize an apply.
WITH h AS (
 SELECT p.oid, p.prosecdef, p.provolatile, md5(p.prosrc) AS definition_md5,
        has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
        has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
        has_function_privilege('service_role',p.oid,'EXECUTE') AS service_execute
 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.oid=to_regprocedure('public.has_verified_guardian_link(uuid,uuid)')
), canonical AS (
 SELECT roles,cmd,permissive,
  replace(regexp_replace(coalesce(qual,''),'[[:space:]()]','','g'),'public.','') AS predicate
 FROM pg_policies WHERE schemaname='public' AND tablename='safety_alerts'
 AND policyname='safety_alerts: linked parent read'
), scan AS (
 SELECT c.relname AS table_name,t.tgname AS trigger_name,t.tgenabled AS enabled_mode,p.proname AS function_name
 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_proc p ON p.oid=t.tgfoid
 WHERE n.nspname='public' AND NOT t.tgisinternal AND (t.tgname IN ('safety_scan_journal','safety_scan_circle','safety_scan_public_circle') OR p.proname='trigger_safety_scan')
)
SELECT jsonb_build_object(
 'guardian_helper',(SELECT to_jsonb(h) FROM h),
 'guardian_parent_policy',(SELECT to_jsonb(canonical) FROM canonical),
 'journal_trigger_count',(SELECT count(*) FROM scan WHERE table_name='journal_entries' AND trigger_name='safety_scan_journal'),
 'journal_scan_function_trigger_count',(SELECT count(*) FROM scan WHERE table_name='journal_entries' AND function_name='trigger_safety_scan'),
 'social_scan_triggers',(SELECT coalesce(jsonb_agg(to_jsonb(scan) ORDER BY table_name,trigger_name),'[]'::jsonb) FROM scan WHERE table_name<>'journal_entries'),
 'legacy_ownership_columns',(SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='safety_alerts' AND column_name IN ('teen_user_id','parent_user_id')),
 'migration_receipts',(SELECT coalesce(jsonb_agg(version ORDER BY version),'[]'::jsonb) FROM supabase_migrations.schema_migrations WHERE version IN ('20260808220000','20261213053120','20261219040600','20261226063000'))
) AS privacy_effect_witness;
