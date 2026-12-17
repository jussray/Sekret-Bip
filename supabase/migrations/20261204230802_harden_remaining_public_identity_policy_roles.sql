-- Match the authenticated-only roles recorded in production, without
-- manufacturing legacy production-only policies in a clean database.
-- Historical production statements are preserved in the Supabase ledger and
-- in the predecessor PR commit. No policy expressions or grants are changed.
begin;

do $replay$
declare
  target record;
  row_security_enabled boolean;
begin
  for target in select * from (values
    ('bip_points', 'bip_points_owner_delete', false),
    ('bip_points', 'bip_points_owner_insert', false),
    ('bip_points', 'bip_points_owner_select', false),
    ('bip_points', 'bip_points_owner_update', false),
    ('bip_points', 'bip_points_self', true),
    ('blocked_users', 'bu_self', false),
    ('bridge_signals', 'bridge_signals: linked parent read', false),
    ('bridge_signals', 'bridge_signals: teen insert', false),
    ('bridge_signals', 'bridge_signals: teen read', false),
    ('circle_comments', 'cc_self_write', false),
    ('circle_posts', 'circle_posts_owner_delete', false),
    ('circle_posts', 'circle_posts_owner_insert', false),
    ('circle_posts', 'circle_posts_owner_select', false),
    ('circle_posts', 'circle_posts_owner_update', false),
    ('circle_posts', 'circle_posts_self', true),
    ('crew_check_ins_legacy_v1', 'crew_check_ins_owner_delete', false),
    ('crew_check_ins_legacy_v1', 'crew_check_ins_owner_insert', false),
    ('crew_check_ins_legacy_v1', 'crew_check_ins_owner_select', false),
    ('crew_check_ins_legacy_v1', 'crew_check_ins_owner_update', false),
    ('crew_check_ins_legacy_v1', 'crew_check_ins_self', true),
    ('crew_circle_posts', 'ccp_crew_read', false),
    ('crew_circle_posts', 'ccp_self_write', false),
    ('founder_ideas', 'founder_ideas_owner', true),
    ('friends_circle_posts', 'fcp_self_write', false),
    ('parent_circle_posts', 'parent_circle_posts_self', true),
    ('parent_notes', 'parent_notes: parent insert', false),
    ('parent_notes', 'parent_notes: parent read', false),
    ('parent_notes', 'parent_notes: teen mark seen', false),
    ('parent_notes', 'parent_notes: teen read', false),
    ('reported_posts', 'rp_self', false),
    ('teen_activity_summary', 'teen_activity_summary: parent read', false),
    ('teen_activity_summary', 'teen_activity_summary: teen all', false)
  ) as inventory(table_name, policy_name, legacy_optional)
  loop
    select c.relrowsecurity into row_security_enabled
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relname = target.table_name
        and c.relkind in ('r', 'p');

    -- The founder-ideas relation itself is a production-only legacy object.
    -- Do not create it, a policy, or a grant as a side effect of replay.
    if not found then
      if target.table_name = 'founder_ideas' and target.policy_name = 'founder_ideas_owner'
          and not exists (
            select 1 from pg_catalog.pg_class c
            join pg_catalog.pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relname = target.table_name
          ) then
        raise notice 'Legacy production-only founder_ideas table not present';
        continue;
      end if;
      raise exception 'RLS migration target table missing: %', target.table_name;
    end if;
    if not row_security_enabled then
      raise exception 'RLS disabled on migration target table: %', target.table_name;
    end if;

    if not exists (
      select 1 from pg_catalog.pg_policies p
        where p.schemaname = 'public' and p.tablename = target.table_name
          and p.policyname = target.policy_name
    ) then
      if target.legacy_optional then
        raise notice 'Legacy production-only policy not present: %.%', target.table_name, target.policy_name;
        continue;
      end if;
      raise exception 'Required policy missing: %.%', target.table_name, target.policy_name;
    end if;

    execute format('alter policy %I on public.%I to authenticated',
                   target.policy_name, target.table_name);
  end loop;
end;
$replay$;

commit;
