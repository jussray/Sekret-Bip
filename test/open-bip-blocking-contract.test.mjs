import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildReadOnlyQuery } from '../scripts/verify-supabase-production-schema.mjs';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const migration = read('supabase/migrations/20261202190500_block_open_bip_author.sql');
const repository = read('src/features/circle/circleRepository.ts');
const screen = read('app/(teen)/circle/feed-v2.tsx');
const support = read('public/support/index.html');
const deletion = read('public/account-deletion/index.html');
const safetyScanMigration = read('supabase/migrations/20260619_safety_scan.sql');
const integrationProbe = read('supabase/probes/open_bip_blocking_phase1.sql');
const freshReplayWorkflow = read('.github/workflows/supabase-fresh-replay.yml');
const productionVerifyProbe = read('supabase/probes/open_bip_blocking_production_verify.sql');
const productionMigrationWorkflow = read('.github/workflows/deploy-supabase-migrations.yml');

test('Open Bip blocking resolves private identity only inside Postgres', () => {
  assert.match(migration, /create or replace function public\.block_public_circle_author_from_post/);
  const feedStart = migration.indexOf('create or replace function public.get_public_circle_feed');
  const feedBody = migration.slice(feedStart);
  assert.match(feedBody, /left join public.circle_profiles cp\s+on cp\.user_id = p\.user_id/i);
  assert.match(feedBody, /select\s+p\.id,\s+cp\.public_id,/s);
  assert.doesNotMatch(feedBody, /select\s+p\.id,\s+p\.user_id,/s);
  const blockStart = migration.indexOf('create or replace function public.block_public_circle_author_from_post');
  const blockBody = migration.slice(blockStart, feedStart);
  assert.match(blockBody, /p\.safety_flagged is false/i);
  assert.match(blockBody, /from public\.blocked_users b/i);
  assert.match(blockBody, /return true/i);
  assert.match(migration, /security definer/i);
  assert.match(migration, /select p\.user_id\s+into v_blocked\s+from public\.public_circle_posts p/i);
  assert.match(migration, /if v_blocked = v_user/i);
  assert.match(migration, /insert into public\.blocked_users \(user_id, blocked_id\)/i);
  assert.match(migration, /on conflict \(user_id, blocked_id\) do nothing/i);
  assert.match(migration, /revoke all on function public\.block_public_circle_author_from_post\(bigint\) from public, anon/i);
  assert.match(migration, /grant execute on function public\.block_public_circle_author_from_post\(bigint\) to authenticated/i);
  assert.match(migration, /revoke all on table public\.blocked_users from public, anon, authenticated/i);
  assert.match(migration, /revoke all on sequence public\.blocked_users_id_seq from public, anon, authenticated/i);

  assert.match(repository, /rpc\('block_public_circle_author_from_post'/);
  assert.match(repository, /authorPublicId: row\.author_user_id/);
  assert.match(screen, /function removeAuthor\(authorPublicId: string\)/);
  assert.match(screen, /post\.authorPublicId !== authorPublicId/);
  assert.match(screen, /removeAuthor\(item\.authorPublicId\)/);
  assert.doesNotMatch(repository, /blocked_id\s*:/);
  assert.doesNotMatch(repository, /from\(['"]blocked_users['"]\)/i);
  assert.doesNotMatch(screen, /blocked_id\s*:/);
});

test('canonical Open Bip feed removes blocked relationships below the UI boundary', () => {
  assert.match(migration, /create or replace function public\.get_public_circle_feed/);
  assert.match(migration, /from public\.blocked_users b/i);
  assert.match(migration, /b\.user_id = v_user and b\.blocked_id = p\.user_id/i);
  assert.match(migration, /b\.user_id = p\.user_id and b\.blocked_id = v_user/i);
  assert.match(migration, /p\.safety_flagged is false/i);

  assert.match(screen, /Block account/);
  assert.match(screen, /blockPublicCircleAuthor\(item\.id\)/);
  assert.match(screen, /accessibilityLabel="Circle safety options"/);
  assert.match(screen, /setItems\(current => current\.filter\(post => post\.id !== itemId\)\)/);
});

test('store-facing UGC safety contract keeps reporting, filtering, and public support discoverable', () => {
  assert.match(screen, /reportPublicCirclePost\(item\.id\)/);
  assert.match(safetyScanMigration, /CREATE TRIGGER safety_scan_public_circle/i);
  assert.match(safetyScanMigration, /AFTER INSERT ON public\.public_circle_posts/i);
  assert.match(support, /href="mailto:support@sekretbip\.net"/i);
  assert.match(support, /contact Se'kret Bip support without signing in/i);
  assert.match(support, /privacy-and-safety/i);
});

test('fresh Supabase replay executes the real Open Bip blocking and privacy integration probe', () => {
  assert.match(freshReplayWorkflow, /Prove Open Bip blocking and pseudonymous identity boundary/);
  assert.match(freshReplayWorkflow, /supabase\/probes\/open_bip_blocking_phase1\.sql/);
  assert.match(freshReplayWorkflow, /supabase\/probes\/open_bip_blocking_production_verify\.sql/);
  const postWitness = productionMigrationWorkflow.split('- name: Verify exact production schema after mutation')[1]
    .split('- name: Retain migration evidence')[0];
  assert.match(postWitness, /REQUIRE_OPEN_BIP_CATALOG: 'true'/);
  assert.match(postWitness, /node scripts\/verify-supabase-production-schema\.mjs/);
  assert.doesNotMatch(postWitness, /SUPABASE_DB_PASSWORD|\bpsql\b/);
  const query = buildReadOnlyQuery({ requireOpenBipCatalog: true });
  for (const witness of [
    'open_bip_catalog_verified', 'block_public_circle_author_from_post(bigint)', 'get_public_circle_feed(integer)',
    'has_function_privilege', 'has_table_privilege', 'has_sequence_privilege',
    'cp.public_id', 'left join public.circle_profiles cp', 'blocked_users_id_seq',
    'auth.uid()', 'auth.jwt()', 'p.safety_flagged is false', 'security definer', 'search_path',
  ]) assert.ok(query.includes(witness), 'read-only release witness must include ' + witness);
  assert.doesNotMatch(buildReadOnlyQuery(), /open_bip_catalog_verified/);
  for (const marker of [
    'public.block_public_circle_author_from_post(v_b_post)',
    'block_rpc_did_not_confirm',
    'blocked_author_still_visible_to_blocker',
    'block_relationship_not_reciprocal',
    'feed_did_not_return_public_circle_id',
    'feed_exposed_private_auth_user_id',
    'anonymous_account_block_was_accepted',
    'repeated_block_not_idempotent',
    'flagged_post_was_accepted',
    'flagged_post_created_block_relationship',
    'anon_role_can_execute_feed_rpc',
    'authenticated_role_cannot_execute_feed_rpc',
    'rollback;',
  ]) {
    assert.ok(integrationProbe.includes(marker), 'integration probe must cover ' + marker);
  }
  for (const marker of [
    'open_bip_block_rpc_missing',
    'anon_can_execute_open_bip_block_rpc',
    'authenticated_cannot_execute_open_bip_block_rpc',
    'anon_can_execute_open_bip_feed_rpc',
    'authenticated_cannot_execute_open_bip_feed_rpc',
    'open_bip_feed_privacy_or_block_filter_drift',
    'open_bip_block_rpc_authority_or_search_path_drift',
    'anon_can_access_private_block_graph',
    'authenticated_can_access_private_block_graph',
    'client_can_access_private_block_sequence',
  ]) {
    assert.ok(productionVerifyProbe.includes(marker), 'production witness must cover ' + marker);
  }
});

test('Google Play deletion resource supports an off-app account deletion request', () => {
  assert.match(deletion, /Delete your account/i);
  assert.match(deletion, /request deletion of your Se'kret Bip account and associated account data/i);
  assert.match(deletion, /even if you no longer have the app installed/i);
  assert.match(deletion, /mailto:support@sekretbip\.net\?subject=/i);
  assert.match(deletion, /Se'kret Bip account deletion request/i);
  assert.match(deletion, /If you can still sign in, you can also start account deletion from account settings/i);
  assert.match(deletion, /\/support\//i);
  assert.match(deletion, /\/privacy-and-safety\//i);
});
