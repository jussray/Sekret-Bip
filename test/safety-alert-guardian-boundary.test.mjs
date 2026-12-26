import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const migrationPath = path.join(
  root,
  'supabase',
  'migrations',
  '20260808220000_require_verified_guardian_for_safety_alerts.sql',
);
const probePath = path.join(
  root,
  'supabase',
  'probes',
  'authorization_safety_alert_guardian_phase1.sql',
);

const migration = fs.readFileSync(migrationPath, 'utf8');
const probe = fs.readFileSync(probePath, 'utf8');
const workflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'safety-alert-guardian-boundary.yml'), 'utf8');

test('database proof applies the repository migration history before running SQL assertions', () => {
  assert.match(workflow, /supabase start -x[\s\S]*supabase db reset --local/);
});

test('verified guardian helper is caller-scoped and relationship-scoped', () => {
  assert.match(migration, /create or replace function public\.has_verified_guardian_link\(/i);
  assert.match(migration, /stable\s+security definer/i);
  assert.match(migration, /set search_path = public, auth/i);
  assert.match(migration, /auth\.uid\(\) = p_teen_user_id/i);
  assert.match(migration, /auth\.uid\(\) = p_parent_user_id/i);
  assert.match(migration, /pl\.teen_user_id = p_teen_user_id/i);
  assert.match(migration, /pl\.parent_user_id = p_parent_user_id/i);
  assert.match(migration, /pl\.status = 'active'/i);
  assert.match(migration, /pl\.is_active = true/i);
});

test('verified guardian helper requires the canonical parent identity state', () => {
  assert.match(migration, /join public\.app_profiles ap/i);
  assert.match(migration, /ap\.account_side = 'parent'/i);
  assert.match(migration, /ap\.onboarding_complete is true/i);
  assert.match(migration, /join public\.account_verification av/i);
  assert.match(migration, /av\.verification_state = 'VERIFIED_GUARDIAN'/i);
});

test('helper execution is not public or anonymous', () => {
  assert.match(
    migration,
    /revoke all on function public\.has_verified_guardian_link\(uuid, uuid\)[\s\S]*from public, anon;/i,
  );
  assert.match(
    migration,
    /grant execute on function public\.has_verified_guardian_link\(uuid, uuid\)[\s\S]*to authenticated, service_role;/i,
  );
});

test('teen safety-alert insert cannot trust a client-supplied parent UUID', () => {
  const insertPolicy = migration.match(
    /alter policy "safety alerts insert teen only"[\s\S]*?\);/i,
  )?.[0] ?? '';

  assert.match(insertPolicy, /teen_user_id = auth\.uid\(\)/i);
  assert.match(
    insertPolicy,
    /public\.has_verified_guardian_link\(teen_user_id, parent_user_id\)/i,
  );
});

test('parent safety-alert reads require verified guardian relationship state', () => {
  const selectPolicy = migration.match(
    /alter policy "safety alerts select linked teen or parent"[\s\S]*?\);/i,
  )?.[0] ?? '';

  assert.match(selectPolicy, /teen_user_id = auth\.uid\(\)/i);
  assert.match(selectPolicy, /parent_user_id = auth\.uid\(\)/i);
  assert.match(
    selectPolicy,
    /public\.has_verified_guardian_link\(teen_user_id, parent_user_id\)/i,
  );
});

test('safety-alert updates cannot retarget a row outside a verified guardian link', () => {
  const updatePolicy = migration.match(
    /alter policy "safety alerts update parent or teen"[\s\S]*?;\s*\nend\n\$migration\$;/i,
  )?.[0] ?? '';

  assert.match(updatePolicy, /with check/i);
  assert.match(
    updatePolicy,
    /public\.has_verified_guardian_link\(teen_user_id, parent_user_id\)/i,
  );
  assert.match(updatePolicy, /teen_user_id = auth\.uid\(\)/i);
  assert.match(updatePolicy, /parent_user_id = auth\.uid\(\)/i);
});

test('adversarial SQL proof covers denied, allowed, and revoked guardian states', () => {
  for (const check of [
    'unverified_linked_parent_target_denied',
    'unrelated_parent_target_denied',
    'verified_guardian_target_allowed',
    'verified_guardian_read_allowed',
    'guardian_downgrade_revokes_read',
  ]) {
    assert.match(probe, new RegExp(check));
  }

  assert.match(probe, /exception when insufficient_privilege/gi);
  assert.match(probe, /PENDING_GUARDIAN_REVIEW/i);
  assert.match(probe, /VERIFIED_GUARDIAN/i);
});

test('SQL proof is synthetic and rollback-contained', () => {
  assert.match(probe, /^-- Se'kret Bip safety-alert verified-guardian authorization proof harness/m);
  assert.match(probe, /\bbegin;/i);
  assert.match(probe, /\brollback;\s*$/i);
  assert.doesNotMatch(probe, /\bcommit;/i);
  assert.match(probe, /@sekret\.invalid/i);
  assert.doesNotMatch(probe, /@[a-z0-9.-]+\.(com|net|org|edu)\b/i);
});

test('migration is transactional and narrowly scoped to safety alerts', () => {
  assert.match(migration, /^begin;/im);
  assert.match(migration, /commit;\s*$/i);
  assert.match(migration, /on public\.safety_alerts/gi);
  assert.doesNotMatch(migration, /alter policy .*journal_entries/i);
  assert.doesNotMatch(migration, /alter policy .*mood_history/i);
  assert.doesNotMatch(migration, /alter policy .*bridge_signals/i);
  assert.doesNotMatch(migration, /alter policy .*parent_notes/i);
});

test('hosted guardian proof uses the current schema and fails on absent or failed assertions', () => {
  const activeProbe = fs.readFileSync(path.join(root, 'supabase', 'probes',
    'authorization_safety_alert_runtime_schema_phase1.sql'), 'utf8');
  const forward = fs.readFileSync(path.join(root, 'supabase', 'migrations',
    '20261219040600_require_verified_guardian_on_canonical_safety_alerts.sql'), 'utf8');
  assert.match(workflow, /--file supabase\/probes\/authorization_safety_alert_runtime_schema_phase1\.sql/);
  assert.match(activeProbe, /unverified_linked_parent_read_denied/);
  assert.match(activeProbe, /guardian_downgrade_revokes_read/);
  assert.match(activeProbe, /v_total <> 8/);
  assert.match(forward, /has_verified_guardian_link\(user_id, auth\.uid\(\)\)/);
  assert.doesNotMatch(forward, /grant|drop policy|alter table/i);
});

test('forward canonical guardian reconciliation retains the reviewed helper and policy without legacy branches', () => {
  const forward = fs.readFileSync(path.join(root, 'supabase', 'migrations',
    '20261226063000_reconcile_canonical_safety_guardian_boundary.sql'), 'utf8');
  const canonical = fs.readFileSync(path.join(root, 'supabase', 'migrations',
    '20261219040600_require_verified_guardian_on_canonical_safety_alerts.sql'), 'utf8');
  const reviewedHelper = migration.slice(migration.indexOf('create or replace function'),
    migration.indexOf('-- Fresh databases')).trim();
  const reviewedPolicy = canonical.slice(canonical.indexOf('alter policy'),
    canonical.indexOf('commit;')).trim();
  assert.ok(forward.includes(reviewedHelper));
  assert.ok(forward.includes(reviewedPolicy));
  assert.match(forward, /^begin;[\s\S]*commit;\s*$/i);
  assert.doesNotMatch(forward, /alter policy "safety alerts (insert|select|update)|drop trigger|schema_migrations/i);
});

test('journal and guardian changes remain separate and the journal migration preserves other triggers', () => {
  const journal = fs.readFileSync(path.join(root, 'supabase', 'migrations',
    '20261213053120_disable_private_journal_passive_safety_scan.sql'), 'utf8')
    .replace(/^--.*$/gm, '').trim();
  assert.equal(journal, 'DROP TRIGGER IF EXISTS safety_scan_journal ON public.journal_entries;');
});

test('privacy-effect witness reads only metadata and separates journal and social trigger scope', () => {
  const witness = fs.readFileSync(path.join(root, 'supabase', 'probes',
    'private_journal_guardian_effect_witness.sql'), 'utf8').replace(/^--.*$/gm, '');
  assert.match(witness, /pg_proc/);
  assert.match(witness, /pg_policies/);
  assert.match(witness, /pg_trigger/);
  assert.match(witness, /journal_trigger_count/);
  assert.match(witness, /journal_scan_function_trigger_count/);
  assert.match(witness, /social_scan_triggers/);
  assert.match(witness, /migration_receipts/);
  assert.doesNotMatch(witness, /\b(?:insert|update|delete|alter|drop|truncate|grant|revoke|execute)\s/i);
  assert.doesNotMatch(witness, /\b(?:from|join)\s+public\./i);
});
