-- Harden identity-bound policies that still inherited PostgreSQL PUBLIC as their role.
-- Predicates are unchanged; this removes anonymous role reachability while preserving authenticated behavior.

begin;

alter policy "bip_points_owner_delete" on public."bip_points" to authenticated;
alter policy "bip_points_owner_insert" on public."bip_points" to authenticated;
alter policy "bip_points_owner_select" on public."bip_points" to authenticated;
alter policy "bip_points_owner_update" on public."bip_points" to authenticated;
alter policy "bip_points_self" on public."bip_points" to authenticated;
alter policy "bu_self" on public."blocked_users" to authenticated;
alter policy "bridge_signals: linked parent read" on public."bridge_signals" to authenticated;
alter policy "bridge_signals: teen insert" on public."bridge_signals" to authenticated;
alter policy "bridge_signals: teen read" on public."bridge_signals" to authenticated;
alter policy "cc_self_write" on public."circle_comments" to authenticated;
alter policy "circle_posts_owner_delete" on public."circle_posts" to authenticated;
alter policy "circle_posts_owner_insert" on public."circle_posts" to authenticated;
alter policy "circle_posts_owner_select" on public."circle_posts" to authenticated;
alter policy "circle_posts_owner_update" on public."circle_posts" to authenticated;
alter policy "circle_posts_self" on public."circle_posts" to authenticated;
alter policy "crew_check_ins_owner_delete" on public."crew_check_ins_legacy_v1" to authenticated;
alter policy "crew_check_ins_owner_insert" on public."crew_check_ins_legacy_v1" to authenticated;
alter policy "crew_check_ins_owner_select" on public."crew_check_ins_legacy_v1" to authenticated;
alter policy "crew_check_ins_owner_update" on public."crew_check_ins_legacy_v1" to authenticated;
alter policy "crew_check_ins_self" on public."crew_check_ins_legacy_v1" to authenticated;
alter policy "ccp_crew_read" on public."crew_circle_posts" to authenticated;
alter policy "ccp_self_write" on public."crew_circle_posts" to authenticated;
alter policy "founder_ideas_owner" on public."founder_ideas" to authenticated;
alter policy "fcp_self_write" on public."friends_circle_posts" to authenticated;
alter policy "parent_circle_posts_self" on public."parent_circle_posts" to authenticated;
alter policy "parent_notes: parent insert" on public."parent_notes" to authenticated;
alter policy "parent_notes: parent read" on public."parent_notes" to authenticated;
alter policy "parent_notes: teen mark seen" on public."parent_notes" to authenticated;
alter policy "parent_notes: teen read" on public."parent_notes" to authenticated;
alter policy "rp_self" on public."reported_posts" to authenticated;
alter policy "teen_activity_summary: parent read" on public."teen_activity_summary" to authenticated;
alter policy "teen_activity_summary: teen all" on public."teen_activity_summary" to authenticated;

commit;
