import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  CIRCLE_AUTH_POLICY_REQUIREMENTS,
  SOCIAL_GUARD_EXPECTED_TABLES,
  buildReadOnlyQuery,
  evaluateCircleAuthPolicies,
  evaluateSocialGuardPolicies,
  verifySupabaseProductionSchema,
} from '../scripts/verify-supabase-production-schema.mjs';

const FIXTURE_VERSION = '20261006040000';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bip-rls-readback-'));
  const migrationsDir = path.join(root, 'migrations');
  fs.mkdirSync(migrationsDir);
  fs.writeFileSync(
    path.join(migrationsDir, `${FIXTURE_VERSION}_social_surfaces_permanent_accounts_only.sql`),
    '-- synthetic migration identity only\n',
  );
  return {
    config: {
      projectRef: 'tbsevonvegdnlyjgplmm',
      token: 'synthetic-test-token',
      migrationsDir,
      evidencePath: path.join(root, 'proof.json'),
    },
  };
}

function providerReply(count, circleAuthenticatedPolicyCount = undefined) {
  const row = {
    live_max_version: FIXTURE_VERSION,
    migration_history: [{
      version: FIXTURE_VERSION,
      name: 'social_surfaces_permanent_accounts_only',
    }],
    pgjwt_installed: true,
    pgjwt_version: '0.2.0',
    social_guard_policy_count: count,
  };
  if (circleAuthenticatedPolicyCount !== undefined) {
    row.circle_authenticated_policy_count = circleAuthenticatedPolicyCount;
  }
  return new Response(JSON.stringify([row]), { status: 200 });
}

test('production witness reads exactly the intended 14 RLS policies without user rows or writes', () => {
  const query = buildReadOnlyQuery();
  assert.equal(SOCIAL_GUARD_EXPECTED_TABLES.length, 14);
  for (const table of SOCIAL_GUARD_EXPECTED_TABLES) {
    assert.ok(query.includes(`'${table}'`), `missing ${table}`);
  }
  assert.match(query, /from pg_policies p/);
  assert.match(query, /p\.permissive = 'RESTRICTIVE'/);
  assert.match(query, /p\.cmd = 'ALL'/);
  assert.match(query, /tbl\.relrowsecurity/);
  assert.match(query, /p\.qual like '%is_anonymous%'/);
  assert.match(query, /p\.with_check like '%is_anonymous%'/);
  assert.match(query, /p\.qual like '%IS FALSE%'/);
  assert.match(query, /p\.with_check like '%IS FALSE%'/);
  assert.doesNotMatch(query, /p\.(?:qual|with_check) like '%false%'/, 'a COALESCE fallback alone does not prove anonymous denial');
  assert.match(query, /from supabase_migrations\.schema_migrations/);
  assert.doesNotMatch(query, /\b(insert|update|delete|alter|drop|create|grant|revoke)\b/i);
});

test('production witness reads the four Circle policies as authenticated-only metadata', () => {
  const query = buildReadOnlyQuery();
  assert.equal(CIRCLE_AUTH_POLICY_REQUIREMENTS.length, 4);
  for (const [table, policy] of CIRCLE_AUTH_POLICY_REQUIREMENTS) {
    assert.ok(query.includes(`p.tablename = '${table}'`), `missing Circle table ${table}`);
    assert.ok(query.includes(`'${policy}'`), `missing Circle policy ${policy}`);
  }
  assert.match(query, /cardinality\(p\.roles\) = 1/);
  assert.match(query, /'authenticated' = any\(p\.roles\)/);
  assert.match(query, /circle_authenticated_policy_count/);
});

test('Circle policy readback accepts only all four authenticated-only roles', () => {
  assert.equal(evaluateCircleAuthPolicies({ circle_authenticated_policy_count: 4 }).verified, true);
  assert.equal(evaluateCircleAuthPolicies({ circle_authenticated_policy_count: 3 }).verified, false);
  assert.equal(evaluateCircleAuthPolicies({ circle_authenticated_policy_count: 0 }).verified, false);
  assert.equal(evaluateCircleAuthPolicies({ circle_authenticated_policy_count: 'broken' }).verified, false);
  assert.equal(evaluateCircleAuthPolicies({}).verified, false);
  assert.equal(evaluateCircleAuthPolicies({}, { allowInjectedFallback: true }).verified, true);
});

test('social policy readback accepts only full coverage', () => {
  assert.equal(evaluateSocialGuardPolicies({ social_guard_policy_count: 14 }).verified, true);
  assert.equal(evaluateSocialGuardPolicies({ social_guard_policy_count: 13 }).verified, false);
  assert.equal(evaluateSocialGuardPolicies({ social_guard_policy_count: 0 }).verified, false);
  assert.equal(evaluateSocialGuardPolicies({ social_guard_policy_count: 'broken' }).verified, false);
  assert.equal(evaluateSocialGuardPolicies({}).verified, false);
  assert.equal(evaluateSocialGuardPolicies({}, { allowInjectedFallback: true }).verified, true);
});

test('release verifier blocks missing effective guards even when migration receipts are complete', async () => {
  const { config } = fixture();
  await assert.rejects(
    verifySupabaseProductionSchema({
      config,
      requireSocialGuardState: true,
      fetchImpl: async () => providerReply(13),
    }),
    /SUPABASE_SOCIAL_RLS_GUARD_DRIFT/,
  );
  const evidence = JSON.parse(fs.readFileSync(config.evidencePath, 'utf8'));
  assert.equal(evidence.status, 'authorization-drift');
  assert.equal(evidence.verified, false);
  assert.equal(evidence.socialGuardObserved, true);
  assert.equal(evidence.socialGuardCount, 13);
  assert.equal(evidence.socialGuardExpected, 14);
  assert.doesNotMatch(JSON.stringify(evidence), /synthetic-test-token/);
});

test('release verifier blocks Circle policies that are not authenticated-only', async () => {
  const { config } = fixture();
  await assert.rejects(
    verifySupabaseProductionSchema({
      config,
      requireSocialGuardState: true,
      requireCircleAuthState: true,
      fetchImpl: async () => providerReply(14, 3),
    }),
    /SUPABASE_CIRCLE_POLICY_ROLE_DRIFT/,
  );
  const evidence = JSON.parse(fs.readFileSync(config.evidencePath, 'utf8'));
  assert.equal(evidence.status, 'authorization-drift');
  assert.equal(evidence.verified, false);
  assert.equal(evidence.circleAuthObserved, true);
  assert.equal(evidence.circleAuthCount, 3);
  assert.equal(evidence.circleAuthExpected, 4);
});

test('complete production policy readback may pass with the exact canonical receipt', async () => {
  const { config } = fixture();
  const evidence = await verifySupabaseProductionSchema({
    config,
    requireSocialGuardState: true,
    requireCircleAuthState: true,
    fetchImpl: async () => providerReply(14, 4),
  });
  assert.equal(evidence.verified, true);
  assert.equal(evidence.socialGuardCount, 14);
  assert.equal(evidence.circleAuthCount, 4);
  assert.equal(evidence.circleAuthExpected, 4);
  assert.equal(evidence.status, 'verified');
});
