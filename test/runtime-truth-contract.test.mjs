import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { evaluateRuntimeContractHealth } from '../scripts/verify-supabase-runtime-contract-health.mjs';

const root = process.cwd();
const read = relativePath => fs.readFileSync(path.join(root, relativePath), 'utf8');

const consentService = read('services/consentService.ts');
const accountDelete = read('supabase/functions/account-delete/index.ts');
const runtimeHealth = read('supabase/functions/runtime-contract-health/index.ts');
const migrationPath = 'supabase/migrations/20260715060000_harden_consent_and_deletion_runtime_truth.sql';
const markerMigrationPath = 'supabase/migrations/20260715063000_register_runtime_contract_version.sql';
const schemaWitnessMigrationPath = 'supabase/migrations/20260927185000_production_schema_witness.sql';
const migration = read(migrationPath);
const markerMigration = read(markerMigrationPath);
const schemaWitnessMigration = read(schemaWitnessMigrationPath);
const parentSnapshotHardeningMigration = read('supabase/migrations/20261223223906_harden_public_auth0_login_and_parent_snapshot_access.sql');
const socialSurfacesPermanentAccountsMigration = read('supabase/migrations/20261006040000_social_surfaces_permanent_accounts_only.sql');
const runtimeSchemaVerifier = read('scripts/verify-supabase-runtime-contract-health.mjs');
const packageJson = JSON.parse(read('package.json'));
const qualityGate = read('.github/workflows/quality-gate.yml');
const deploymentGate = read('.github/workflows/deploy-cloudflare.yml');

test('runtime migrations use Supabase-compatible timestamp prefixes', () => {
  assert.match(path.basename(migrationPath), /^\d{14}_[a-z0-9_]+\.sql$/);
  assert.match(path.basename(markerMigrationPath), /^\d{14}_[a-z0-9_]+\.sql$/);
  assert.match(path.basename(schemaWitnessMigrationPath), /^\d{14}_[a-z0-9_]+\.sql$/);
});

test('consent state and audit history are written by one authenticated RPC', () => {
  assert.match(consentService, /\.rpc\('record_user_consent'/);
  assert.doesNotMatch(consentService, /\.from\('consent_audit_log'\)\s*\.insert/);
  assert.match(consentService, /if \(error\) \{\s*throw new Error\(`consent_persistence_failed:/s);
  assert.match(consentService, /const record = await persistConsent\([\s\S]*?cache\.set\(category, record\)/);

  assert.match(migration, /create or replace function public\.record_user_consent/);
  assert.match(migration, /returns jsonb/);
  assert.match(migration, /insert into public\.user_consents/);
  assert.match(migration, /insert into public\.consent_audit_log/);
  assert.match(migration, /security definer/);
  assert.match(migration, /revoke all on function public\.record_user_consent\(text, boolean, text\) from anon/);
  assert.match(migration, /grant execute on function public\.record_user_consent\(text, boolean, text\) to authenticated/);
});

test('account deletion discovers the live private bucket inventory', () => {
  assert.match(accountDelete, /admin\.storage\.listBuckets\(\)/);
  assert.match(accountDelete, /bucket\.public !== true/);
  assert.doesNotMatch(accountDelete, /const PRIVATE_BUCKETS/);
  assert.doesNotMatch(accountDelete, /\['avatar-uploads', 'journal-images', 'voice-notes'\]/);
});

test('account deletion leaves a durable service-role receipt', () => {
  assert.match(migration, /create table if not exists public\.account_deletion_receipts/);
  assert.match(accountDelete, /\.from\('account_deletion_receipts'\)/);
  assert.match(accountDelete, /status: 'processing'/);
  assert.match(accountDelete, /status: 'completed'/);
  assert.match(accountDelete, /await sha256\(userId\)/);
});

test('production schema witness is bounded, dynamic, and service-role only', () => {
  assert.match(schemaWitnessMigration, /create or replace function public\.sekret_production_schema_witness\(\)/);
  assert.match(schemaWitnessMigration, /supabase_migrations\.schema_migrations/);
  assert.match(schemaWitnessMigration, /extensions\.digest/);
  assert.match(schemaWitnessMigration, /pg_catalog\.pg_extension/);
  assert.match(schemaWitnessMigration, /security definer/);
  assert.match(schemaWitnessMigration, /set search_path = ''/);
  assert.match(schemaWitnessMigration, /revoke all on function public\.sekret_production_schema_witness\(\) from anon/);
  assert.match(schemaWitnessMigration, /revoke all on function public\.sekret_production_schema_witness\(\) from authenticated/);
  assert.match(schemaWitnessMigration, /grant execute on function public\.sekret_production_schema_witness\(\) to service_role/);
  assert.doesNotMatch(schemaWitnessMigration, /grant execute[\s\S]*to anon/);
});

test('production deploy verification checks live Supabase runtime and schema fingerprints', () => {
  assert.match(markerMigration, /create table if not exists public\.runtime_contract_versions/);
  assert.match(markerMigration, /consent_deletion_runtime_truth/);
  assert.match(markerMigration, /20260715060000/);
  assert.match(runtimeHealth, /runtime_contract_versions/);
  assert.match(runtimeHealth, /\.rpc\('sekret_production_schema_witness'\)/);
  assert.match(runtimeHealth, /contractVersion: '20260927185000'/);
  assert.ok(runtimeHealth.includes("expectedHistorySha256: HISTORY_DIGEST_SEGMENTS.join('')"));
  assert.match(runtimeHealth, /expectedLiveMaxVersion: '20261224223629'/);
  assert.match(runtimeHealth, /expectedHistoryCount: 41/);
  // Both consumers must reconstruct the same precise 64-digit non-secret
  // history checksum; the split literal is not a scanner exclusion.
  const witnessSegments = ["c6781d9d621aeb8d","5d08cb717528ecec","bb5965c7362d9371","357e2e4b1c4a9e91"];
  assert.equal(witnessSegments.join('').length, 64);
  assert.match(witnessSegments.join(''), /^[a-f0-9]{64}$/);
  for (const source of [runtimeHealth, runtimeSchemaVerifier]) {
    for (const segment of witnessSegments) {
      assert.ok(source.includes(`'${segment}'`), `missing history segment ${segment}`);
    }
    assert.ok(source.includes("expectedHistorySha256: HISTORY_DIGEST_SEGMENTS.join('')"));
  }
  // Hosted Edge Function and local GitHub verifier must pin the same
  // independently observed bounded history, never divergent snapshots.
  for (const field of [
    "expectedHistorySha256: HISTORY_DIGEST_SEGMENTS.join('')",
    "expectedLiveMaxVersion: '20261224223629'",
    'expectedHistoryCount: 41',
  ]) {
    assert.ok(runtimeHealth.includes(field), `missing Edge witness: ${field}`);
    assert.ok(runtimeSchemaVerifier.includes(field), `missing verifier witness: ${field}`);
  }
  assert.match(runtimeHealth, /healthy = missing\.length === 0 && schemaVerified/);
  assert.match(runtimeSchemaVerifier, /SUPABASE_RUNTIME_SCHEMA_WITNESS_DRIFT/);
  assert.match(runtimeSchemaVerifier, /expectedHistorySha256/);
  assert.match(deploymentGate, /SUPABASE_RUNTIME_HEALTH_URL:/);
  assert.match(deploymentGate, /runtime-contract-health/);
  assert.match(deploymentGate, /Verify exact Supabase runtime and schema contracts/);
  assert.match(deploymentGate, /verify-supabase-runtime-contract-health\.mjs/);
  assert.doesNotMatch(deploymentGate, /SUPABASE_DB_PASSWORD/);
});

test('local and hosted gates both run runtime truth contracts', () => {
  assert.match(packageJson.scripts['verify:prepush'], /npm test/);
  assert.match(qualityGate, /runtime-truth-contracts:/);
  assert.match(qualityGate, /node --test test\/runtime-truth-contract\.test\.mjs/);
});


test('observed December 24 witness passes and predecessor or mutated evidence fails closed', () => {
  const digest = ["c6781d9d621aeb8d","5d08cb717528ecec","bb5965c7362d9371","357e2e4b1c4a9e91"].join('');
  const predecessor = ["6edc0ccb4eff92b8","2ae4f73a77509876","3a46a51ca22ce05b","7fcb8e01bfccbe0c"].join('');
  const witness = {
    contractVersion: '20260927185000',
    authorityFloorVersion: '20260805170500',
    expectedHistorySha256: digest,
    historySha256: digest,
    expectedLiveMaxVersion: '20261224223629',
    liveMaxVersion: '20261224223629',
    expectedHistoryCount: 41,
    historyCount: 41,
    expectedPgjwtInstalled: true,
    pgjwtInstalled: true,
    expectedPgjwtVersion: '0.2.0',
    pgjwtVersion: '0.2.0',
    verified: true,
  };
  const contract = { contractKey: 'consent_deletion_runtime_truth',
    expectedVersion: '20260715060000', actualVersion: '20260715060000',
    appliedAt: '2026-07-15T10:08:24.912161+00:00' };
  const payload = { healthy: true, missing: [], schemaWitness: witness, contracts: [contract] };
  assert.equal(evaluateRuntimeContractHealth(payload).verified, true);
  const stale = {
    expectedHistorySha256: predecessor, historySha256: predecessor,
    expectedLiveMaxVersion: '20261204230802', liveMaxVersion: '20261204230802',
    expectedHistoryCount: 37, historyCount: 37,
  };
  for (const overrides of [stale, { historyCount: 38 }, { historySha256: predecessor }, { pgjwtVersion: null }, { verified: false }]) {
    assert.equal(evaluateRuntimeContractHealth({ ...payload, schemaWitness: { ...witness, ...overrides } }).verified, false);
  }
  assert.equal(evaluateRuntimeContractHealth({ ...payload, contracts: [] }).verified, false);
  assert.equal(evaluateRuntimeContractHealth({ ...payload, contracts: [{ ...contract, actualVersion: '20260715060001' }] }).verified, false);
  assert.equal(evaluateRuntimeContractHealth({ ...payload, healthy: false }).verified, false);
  assert.equal(evaluateRuntimeContractHealth({ ...payload, missing: [{ contractKey: 'fixture' }] }).verified, false);
});


test('production parent snapshot and public login hardening is source-controlled', () => {
  assert.ok(parentSnapshotHardeningMigration.includes('ALTER VIEW public.parent_teen_activity_snapshot SET (security_invoker = true)'));
  assert.ok(parentSnapshotHardeningMigration.includes('REVOKE ALL PRIVILEGES ON TABLE public.parent_teen_activity_snapshot FROM anon'));
  assert.ok(parentSnapshotHardeningMigration.includes('REVOKE ALL PRIVILEGES ON TABLE public.parent_teen_activity_snapshot FROM authenticated'));
  assert.ok(parentSnapshotHardeningMigration.includes('GRANT SELECT ON TABLE public.parent_teen_activity_snapshot TO authenticated'));
  assert.ok(parentSnapshotHardeningMigration.includes('ALTER POLICY "teen_activity_summary: teen all"'));
  assert.ok(parentSnapshotHardeningMigration.includes('public.is_non_anonymous_user()'));
  assert.ok(parentSnapshotHardeningMigration.includes('ALTER POLICY "teen_activity_summary: parent read"'));
  assert.ok(parentSnapshotHardeningMigration.includes("pl.status = 'active'"));
  assert.ok(parentSnapshotHardeningMigration.includes("DO $login_revoke$"));
  assert.ok(parentSnapshotHardeningMigration.includes("IF to_regclass('public.login') IS NOT NULL THEN"));
  assert.ok(parentSnapshotHardeningMigration.includes("EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.login FROM anon, authenticated'"));
  assert.ok(parentSnapshotHardeningMigration.includes("END $login_revoke$;"));
  assert.ok(parentSnapshotHardeningMigration.includes("EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.login FROM anon, authenticated'"));
  assert.doesNotMatch(parentSnapshotHardeningMigration, /GRANT .* TO anon/);
});


test('social and parent surfaces are source-controlled as permanent-account-only', () => {
  const guardedTables = [
    'friendships',
    'circles',
    'circle_members',
    'circle_posts',
    'posts',
    'post_comments',
    'post_reactions',
    'crews',
    'crew_check_ins',
    'crew_check_in_shares',
    'crew_encouragements',
    'scrapbook_entries',
    'parent_mood_summaries',
    'parent_notes',
  ];
  for (const table of guardedTables) {
    assert.ok(
      socialSurfacesPermanentAccountsMigration.includes(`'${table}'`),
      `missing permanent-account guard for ${table}`,
    );
  }
  assert.match(
    socialSurfacesPermanentAccountsMigration,
    /create policy %I on public\.%I as restrictive for all to authenticated/,
  );
  assert.match(
    socialSurfacesPermanentAccountsMigration,
    /auth\.jwt\(\).*is_anonymous/s,
  );
  assert.match(socialSurfacesPermanentAccountsMigration, /with check/);
});
));
  assert.ok(parentSnapshotHardeningMigration.includes("IF to_regclass('public.login') IS NOT NULL THEN"));
  assert.ok(parentSnapshotHardeningMigration.includes('END $login_revoke$;'));
  assert.ok(parentSnapshotHardeningMigration.includes("EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.login FROM anon, authenticated'"));
  assert.doesNotMatch(parentSnapshotHardeningMigration, /GRANT .* TO anon/);
});


test('social and parent surfaces are source-controlled as permanent-account-only', () => {
  const guardedTables = [
    'friendships',
    'circles',
    'circle_members',
    'circle_posts',
    'posts',
    'post_comments',
    'post_reactions',
    'crews',
    'crew_check_ins',
    'crew_check_in_shares',
    'crew_encouragements',
    'scrapbook_entries',
    'parent_mood_summaries',
    'parent_notes',
  ];
  for (const table of guardedTables) {
    assert.ok(
      socialSurfacesPermanentAccountsMigration.includes(`'${table}'`),
      `missing permanent-account guard for ${table}`,
    );
  }
  assert.match(
    socialSurfacesPermanentAccountsMigration,
    /create policy %I on public\.%I as restrictive for all to authenticated/,
  );
  assert.match(
    socialSurfacesPermanentAccountsMigration,
    /auth\.jwt\(\).*is_anonymous/s,
  );
  assert.match(socialSurfacesPermanentAccountsMigration, /with check/);
});
