import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { assertReadOnlySql } from './helpers/assert-read-only-sql.mjs';

import {
  CIRCLE_AUTH_POLICY_REQUIREMENTS,
  PRODUCTION_HISTORY_ACCEPTED_ALIASES,
  PRODUCTION_HISTORY_AUTHORITY_FLOOR,
  buildReadOnlyQuery,
  deriveRepositoryMigrationIdentities,
  deriveRepositorySchemaVersion,
  evaluateMigrationHistory,
  evaluateSchemaRow,
  extractRows,
  normalizeMigrationName,
  verifySupabaseProductionSchema,
} from '../scripts/verify-supabase-production-schema.mjs';

const CURRENT_MAIN_SCHEMA_HEAD = '20260811132800';
const workflowPath = '.github/workflows/deploy-cloudflare.yml';

const REQUIRED_HISTORY_FIXTURES = [
  { version: '20260805170500', name: 'extend_auth_profile_sync_identity' },
  { version: '20260806024500', name: 'harden_uos_set_updated_at_search_path' },
  { version: '20260808222500', name: 'reconcile_safety_alert_runtime_schema' },
  { version: '20260808223500', name: 'lock_safety_alert_table_grants' },
  { version: '20260811132500', name: 'extend_onboarding_stage_enum' },
  { version: '20260811132600', name: 'reconcile_onboarding_and_moods_contract' },
  { version: '20260811132700', name: 'revoke_uos_trigger_execute' },
  { version: '20260811132800', name: 'align_first_mood_trigger_search_path' },
  { version: '20260811134000', name: 'harden_circle_friendships_write_path' },
  { version: '20260813222000', name: 'founder_owned_auth_identity' },
];

const ACCEPTED_LIVE_RECEIPTS = [
  { version: '20260806020640', name: 'extend_auth_profile_sync_identity' },
  { version: '20260808073044', name: '20260808073044_harden_uos_set_updated_at_search_path' },
  { version: '20260808221720', name: 'reconcile_safety_alert_runtime_schema' },
  { version: '20260808222306', name: 'lock_safety_alert_table_grants' },
  { version: '20260813222648', name: 'founder_owned_auth_identity' },
];

function fakeResponse({ ok = true, status = 201, body = [] } = {}) {
  return {
    ok,
    status,
    async text() {
      return JSON.stringify(body);
    },
  };
}

function migrationDir(names) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sekret-migrations-'));
  for (const name of names) fs.writeFileSync(path.join(root, name), '-- fixture\n', 'utf8');
  return root;
}

function historyRow(history) {
  return {
    live_max_version: history.map((migration) => migration.version).sort().at(-1) ?? '',
    migration_history: history,
  };
}

test('repository schema head derives from the newest canonical 14-digit migration', async () => {
  const dir = migrationDir([
    '0001_init.sql',
    '20260614_sekret_reply.sql',
    '20260811132500_extend_onboarding_stage_enum.sql',
    '20260811132800_align_first_mood_trigger_search_path.sql',
  ]);

  assert.equal(await deriveRepositorySchemaVersion(dir), CURRENT_MAIN_SCHEMA_HEAD);
});

test('repository schema head automatically advances when a newer migration is added', async () => {
  const dir = migrationDir([
    '20260811132800_align_first_mood_trigger_search_path.sql',
    '20260811134000_harden_circle_friendships_write_path.sql',
  ]);

  assert.equal(await deriveRepositorySchemaVersion(dir), '20260811134000');
});

test('repository schema derivation fails closed without a canonical migration', async () => {
  const dir = migrationDir(['0001_init.sql', '20260614_sekret_reply.sql']);
  await assert.rejects(
    deriveRepositorySchemaVersion(dir),
    /No canonical 14-digit Supabase migration/,
  );
});

test('production history authority starts at the accepted issue 502 identity-sync boundary', () => {
  assert.equal(PRODUCTION_HISTORY_AUTHORITY_FLOOR, '20260805170500');
});

test('accepted production aliases are explicit evidence-backed receipt pairs', () => {
  assert.deepEqual(PRODUCTION_HISTORY_ACCEPTED_ALIASES, {
    '20260718035000': '20260723203050',
    '20260718035500': '20260723203116',
    '20260805170500': '20260806020640',
    '20260806024500': '20260808073044',
    '20260808222500': '20260808221720',
    '20260808223500': '20260808222306',
    '20260813222000': '20260813222648',
  });
});

test('repository history identities are bounded at the production authority floor', async () => {
  const dir = migrationDir([
    '20260804000000_before_authority_floor.sql',
    '20260805170500_extend_auth_profile_sync_identity.sql',
    '20260811132500_extend_onboarding_stage_enum.sql',
    '20260813222000_founder_owned_auth_identity.sql',
  ]);

  assert.deepEqual(await deriveRepositoryMigrationIdentities(dir), [
    { version: '20260805170500', name: 'extend_auth_profile_sync_identity' },
    { version: '20260811132500', name: 'extend_onboarding_stage_enum' },
    { version: '20260813222000', name: 'founder_owned_auth_identity' },
  ]);
});

test('canonical migration names normalize repository and execution-time receipt forms', () => {
  assert.equal(
    normalizeMigrationName('20260806024500_harden_uos_set_updated_at_search_path'),
    'harden_uos_set_updated_at_search_path',
  );
  assert.equal(
    normalizeMigrationName('20260813222000_founder_owned_auth_identity.sql'),
    'founder_owned_auth_identity',
  );
  assert.equal(normalizeMigrationName('founder_owned_auth_identity'), 'founder_owned_auth_identity');
});

test('read-only witness queries full live migration identity history', () => {
  const query = buildReadOnlyQuery();
  assert.match(query, /max\(version\)/i);
  assert.match(query, /jsonb_agg/i);
  assert.match(query, /jsonb_build_object\('version', version, 'name', name\)/i);
  assert.match(query, /from supabase_migrations\.schema_migrations/i);
  assertReadOnlySql(query);
});

test('row normalization accepts Management API response wrappers', () => {
  const row = { live_max_version: CURRENT_MAIN_SCHEMA_HEAD };
  assert.deepEqual(extractRows([row]), [row]);
  assert.deepEqual(extractRows({ result: [row] }), [row]);
  assert.deepEqual(extractRows({ data: [row] }), [row]);
  assert.deepEqual(extractRows({ rows: [row] }), [row]);
});

test('legacy row helper still reports exact max-version equality for non-production callers', () => {
  assert.equal(evaluateSchemaRow({
    live_max_version: CURRENT_MAIN_SCHEMA_HEAD,
  }, CURRENT_MAIN_SCHEMA_HEAD).verified, true);

  assert.equal(evaluateSchemaRow({
    live_max_version: '20260808222306',
  }, CURRENT_MAIN_SCHEMA_HEAD).verified, false);

  assert.equal(evaluateSchemaRow({
    live_max_version: '20260811134000',
  }, CURRENT_MAIN_SCHEMA_HEAD).verified, false);
});

test('execution-time aliases represent canonical migrations only when explicitly accepted', () => {
  const completeHistory = [
    ...ACCEPTED_LIVE_RECEIPTS,
    ...REQUIRED_HISTORY_FIXTURES
      .filter((migration) => migration.version.startsWith('20260811'))
      .map((migration) => ({ ...migration })),
  ];

  const evaluated = evaluateMigrationHistory(
    historyRow(completeHistory),
    REQUIRED_HISTORY_FIXTURES,
  );

  assert.equal(evaluated.verified, true);
  assert.deepEqual(evaluated.missingCanonicalVersions, []);
  assert.deepEqual(evaluated.unexpectedRecentVersions, []);
  assert.deepEqual(
    evaluated.acceptedAliasVersions.map((alias) => alias.canonicalVersion),
    [
      '20260805170500',
      '20260806024500',
      '20260808222500',
      '20260808223500',
      '20260813222000',
    ],
  );
  assert.equal(evaluated.expectedVersion, '20260813222000');
  assert.equal(evaluated.liveMaxVersion, '20260813222648');
});

test('canonical history can coexist with its preserved accepted execution receipt', () => {
  const required = [{ version: '20260813222000', name: 'founder_owned_auth_identity' }];
  const evaluated = evaluateMigrationHistory(
    historyRow([
      { version: '20260813222000', name: 'founder_owned_auth_identity' },
      { version: '20260813222648', name: 'founder_owned_auth_identity' },
    ]),
    required,
  );

  assert.equal(evaluated.verified, true);
  assert.deepEqual(evaluated.representedCanonicalVersions, ['20260813222000']);
  assert.deepEqual(evaluated.acceptedAliasVersions, [{
    canonicalVersion: '20260813222000',
    liveVersion: '20260813222648',
    name: 'founder_owned_auth_identity',
  }]);
  assert.deepEqual(evaluated.unexpectedRecentVersions, []);
});

test('an unproved alias fails closed even when it reuses the canonical migration name', () => {
  const required = [{ version: '20260813222000', name: 'founder_owned_auth_identity' }];
  const evaluated = evaluateMigrationHistory(
    historyRow([{ version: '20260813223000', name: 'founder_owned_auth_identity' }]),
    required,
  );

  assert.equal(evaluated.verified, false);
  assert.deepEqual(evaluated.acceptedAliasVersions, []);
  assert.deepEqual(evaluated.missingCanonicalVersions, ['20260813222000']);
  assert.deepEqual(evaluated.unexpectedRecentVersions, [{
    liveVersion: '20260813223000',
    name: 'founder_owned_auth_identity',
  }]);
});

test('production-shaped recent history stays red while the five August 11 migrations are missing', () => {
  const evaluated = evaluateMigrationHistory(
    historyRow(ACCEPTED_LIVE_RECEIPTS),
    REQUIRED_HISTORY_FIXTURES,
  );

  assert.equal(evaluated.verified, false);
  assert.deepEqual(evaluated.missingCanonicalVersions, [
    '20260811132500',
    '20260811132600',
    '20260811132700',
    '20260811132800',
    '20260811134000',
  ]);
  assert.deepEqual(evaluated.unexpectedRecentVersions, []);
});

test('latest execution-time receipt cannot fake green over earlier missing migrations', () => {
  const evaluated = evaluateMigrationHistory(
    historyRow([{ version: '20260813222648', name: 'founder_owned_auth_identity' }]),
    REQUIRED_HISTORY_FIXTURES,
  );

  assert.equal(evaluated.verified, false);
  assert.ok(evaluated.missingCanonicalVersions.includes('20260811132500'));
  assert.ok(evaluated.missingCanonicalVersions.includes('20260808223500'));
  assert.deepEqual(evaluated.acceptedAliasVersions, [{
    canonicalVersion: '20260813222000',
    liveVersion: '20260813222648',
    name: 'founder_owned_auth_identity',
  }]);
});

test('unknown recent production migration fails closed', () => {
  const completeHistory = REQUIRED_HISTORY_FIXTURES.map((migration) => ({ ...migration }));
  completeHistory.push({
    version: '20260813223000',
    name: 'unexpected_direct_production_change',
  });

  const evaluated = evaluateMigrationHistory(
    historyRow(completeHistory),
    REQUIRED_HISTORY_FIXTURES,
  );

  assert.equal(evaluated.verified, false);
  assert.deepEqual(evaluated.missingCanonicalVersions, []);
  assert.deepEqual(evaluated.unexpectedRecentVersions, [{
    liveVersion: '20260813223000',
    name: 'unexpected_direct_production_change',
  }]);
});

test('production verifier derives repo head, uses read-only Management API, and writes redacted evidence', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sekret-supabase-schema-'));
  const migrationsDir = path.join(tmp, 'migrations');
  const evidencePath = path.join(tmp, 'evidence.json');
  fs.mkdirSync(migrationsDir);
  fs.writeFileSync(
    path.join(migrationsDir, `${CURRENT_MAIN_SCHEMA_HEAD}_latest.sql`),
    '-- fixture\n',
    'utf8',
  );

  let observedUrl = '';
  let observedOptions = null;
  const evidence = await verifySupabaseProductionSchema({
    config: {
      token: 'secret-token-for-test',
      projectRef: 'tbsevonvegdnlyjgplmm',
      migrationsDir,
      evidencePath,
    },
    fetchImpl: async (url, options) => {
      observedUrl = url;
      observedOptions = options;
      return fakeResponse({
        body: [{
          live_max_version: CURRENT_MAIN_SCHEMA_HEAD,
          migration_history: [{ version: CURRENT_MAIN_SCHEMA_HEAD, name: 'latest' }],
        }],
      });
    },
  });

  assert.equal(evidence.verified, true);
  assert.equal(evidence.expectedVersion, CURRENT_MAIN_SCHEMA_HEAD);
  assert.equal(evidence.liveMaxVersion, CURRENT_MAIN_SCHEMA_HEAD);
  assert.match(observedUrl, /\/database\/query$/);
  assert.equal(observedOptions.method, 'POST');
  assert.match(observedOptions.headers.Authorization, /^Bearer /);
  const observedBody = JSON.parse(observedOptions.body);
  assert.equal(observedBody.read_only, true);
  assert.match(observedBody.query, /supabase_migrations\.schema_migrations/);
  assert.match(observedBody.query, /jsonb_agg/);

  const retained = fs.readFileSync(evidencePath, 'utf8');
  assert.doesNotMatch(retained, /secret-token-for-test/);
  assert.match(retained, /"verified": true/);
});

test('production verifier fails closed when full migration history is absent even if max head matches', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sekret-supabase-schema-history-missing-'));
  const migrationsDir = path.join(tmp, 'migrations');
  const evidencePath = path.join(tmp, 'evidence.json');
  fs.mkdirSync(migrationsDir);
  fs.writeFileSync(
    path.join(migrationsDir, `${CURRENT_MAIN_SCHEMA_HEAD}_latest.sql`),
    '-- fixture\n',
    'utf8',
  );

  await assert.rejects(
    verifySupabaseProductionSchema({
      config: {
        token: 'secret-token-for-test',
        projectRef: 'tbsevonvegdnlyjgplmm',
        migrationsDir,
        evidencePath,
      },
      fetchImpl: async () => fakeResponse({
        body: [{ live_max_version: CURRENT_MAIN_SCHEMA_HEAD }],
      }),
    }),
    /Supabase production migration history is missing or malformed/,
  );

  const retained = fs.readFileSync(evidencePath, 'utf8');
  assert.match(retained, /"error": "production_migration_history_unavailable"/);
  assert.match(retained, /"verified": false/);
  assert.doesNotMatch(retained, /secret-token-for-test/);
});

test('production verifier fails closed when required migration identity is missing and retains non-secret evidence', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sekret-supabase-schema-drift-'));
  const migrationsDir = path.join(tmp, 'migrations');
  const evidencePath = path.join(tmp, 'evidence.json');
  fs.mkdirSync(migrationsDir);
  fs.writeFileSync(
    path.join(migrationsDir, `${CURRENT_MAIN_SCHEMA_HEAD}_latest.sql`),
    '-- fixture\n',
    'utf8',
  );

  await assert.rejects(
    verifySupabaseProductionSchema({
      config: {
        token: 'secret-token-for-test',
        projectRef: 'tbsevonvegdnlyjgplmm',
        migrationsDir,
        evidencePath,
      },
      fetchImpl: async () => fakeResponse({
        body: [{
          live_max_version: '20260808222306',
          migration_history: [{ version: '20260808222306', name: 'legacy_receipt' }],
        }],
      }),
    }),
    /SUPABASE_PRODUCTION_SCHEMA_DRIFT: repo_head=20260811132800, live_head=20260808222306/,
  );

  const retained = fs.readFileSync(evidencePath, 'utf8');
  assert.doesNotMatch(retained, /secret-token-for-test/);
  assert.match(retained, /"verified": false/);
  assert.match(retained, /"missingCanonicalVersions"/);
});

test('Cloudflare release workflow validates a trusted current-main target before checkout or Production secret use', () => {
  const workflow = fs.readFileSync(workflowPath, 'utf8');
  assert.match(workflow, /supabase\/migrations\/\*\*/);
  assert.match(workflow, /verify-native-deployment:\n(?:.|\n)*?environment: Production/);
  assert.match(workflow, /name: Validate trusted release target before checkout/);
  assert.match(workflow, /commits\/main/);
  assert.match(workflow, /Refusing to expose Production-scoped secrets to a target that is not current main/);
  assert.match(workflow, /id: supabase_schema/);
  assert.match(workflow, /verify-supabase-production-schema\.mjs/);
  assert.match(workflow, /SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/);
  assert.match(workflow, /^      SUPABASE_SCHEMA_EVIDENCE_PATH: artifacts\/supabase-management-api-schema\.json$/m);
  assert.match(workflow, /^      SUPABASE_RUNTIME_HEALTH_EVIDENCE_PATH: artifacts\/supabase-runtime-contract-health\.json$/m);
  assert.match(workflow, /id: supabase_management_identity/);
  assert.match(workflow, /run: node scripts\/verify-supabase-runtime-contract-health\.mjs/);
  assert.doesNotMatch(workflow, /EXPECTED_SUPABASE_SCHEMA_VERSION/);

  const trustedTargetIndex = workflow.indexOf('name: Validate trusted release target before checkout');
  const checkoutIndex = workflow.indexOf('name: Check out release commit under verification');
  const schemaWitnessIndex = workflow.indexOf('id: supabase_schema');
  const cloudflareReleaseIndex = workflow.indexOf('id: cloudflare_release');
  assert.notEqual(trustedTargetIndex, -1, 'Trusted-target validation must exist');
  assert.notEqual(checkoutIndex, -1, 'Release checkout must exist');
  assert.notEqual(schemaWitnessIndex, -1, 'Supabase schema witness must exist');
  assert.notEqual(cloudflareReleaseIndex, -1, 'Cloudflare exact-release witness must exist');
  assert.ok(
    trustedTargetIndex < checkoutIndex,
    'Current-main trust must be established before target-controlled code is checked out',
  );
  assert.ok(
    checkoutIndex < schemaWitnessIndex,
    'The Supabase token must only reach code after trusted-target validation and checkout',
  );
  assert.ok(
    schemaWitnessIndex < cloudflareReleaseIndex,
    'Supabase schema drift must fail before the long Cloudflare exact-release wait',
  );
});

test('blocked release receipts stage the trusted publisher dependency closure from one exact current-main tree', () => {
  const workflow = fs.readFileSync(workflowPath, 'utf8');

  assert.ok(workflow.includes('trusted_release_dir="$RUNNER_TEMP/sekret-production-release-proof"'));
  assert.ok(workflow.includes('for script in publish-production-release-observation.mjs production-release-checks.mjs; do'));
  assert.ok(workflow.includes('/contents/scripts/$script?ref=$current_main'));
  assert.ok(workflow.includes('test -s "$trusted_release_dir/$script"'));
  assert.ok(workflow.includes('node "$RUNNER_TEMP/sekret-production-release-proof/publish-production-release-observation.mjs"'));

  const currentMainIndex = workflow.indexOf('current_main="$({');
  const trustedReleaseDirIndex = workflow.indexOf('trusted_release_dir="$RUNNER_TEMP/sekret-production-release-proof"');
  const targetFormatIndex = workflow.indexOf('[[ "$TARGET_SHA" =~ ^[0-9a-fA-F]{40}$ ]]');
  const checkoutIndex = workflow.indexOf('name: Check out release commit under verification');
  const blockerIndex = workflow.indexOf('name: Publish blocked exact production observation');
  const trustedBlockerRunIndex = workflow.indexOf('node "$RUNNER_TEMP/sekret-production-release-proof/publish-production-release-observation.mjs"');

  for (const [label, index] of [
    ['current main lookup', currentMainIndex],
    ['trusted dependency staging', trustedReleaseDirIndex],
    ['target format validation', targetFormatIndex],
    ['release checkout', checkoutIndex],
    ['blocked observation step', blockerIndex],
    ['trusted blocker publisher run', trustedBlockerRunIndex],
  ]) {
    assert.notEqual(index, -1, label + ' must exist');
  }

  assert.ok(
    currentMainIndex < trustedReleaseDirIndex && trustedReleaseDirIndex < targetFormatIndex,
    'The complete publisher dependency closure must be pinned to current main before an invalid target can fail',
  );
  assert.ok(
    targetFormatIndex < checkoutIndex,
    'Untrusted target-controlled code must never be checked out before validation',
  );
  assert.ok(
    blockerIndex < trustedBlockerRunIndex,
    'The blocked-attempt step must execute the trusted current-main publisher',
  );
});

test('production verifier serializes release checks and revalidates current main immediately before secret-backed schema proof', () => {
  const workflow = fs.readFileSync(workflowPath, 'utf8');

  assert.match(workflow, /concurrency:\n\s+group: cloudflare-native-production\n\s+cancel-in-progress: true/);
  assert.doesNotMatch(workflow, /group: cloudflare-native-production-\$\{\{/);
  assert.match(workflow, /name: Revalidate current main before Production secret use/);
  assert.match(workflow, /id: trusted_current_main/);
  assert.match(workflow, /Production verification target is no longer current main; refusing secret-backed verification/);
  assert.match(workflow, /"trusted_current_main":"\$\{\{ steps\.trusted_current_main\.outcome \}\}"/);

  const installIndex = workflow.indexOf('name: Install repository dependencies');
  const revalidateIndex = workflow.indexOf('name: Revalidate current main before Production secret use');
  const schemaWitnessIndex = workflow.indexOf('name: Verify exact Supabase runtime and schema contracts');
  const secretIndex = workflow.indexOf('SUPABASE_ACCESS_TOKEN: ${{ secrets.SUPABASE_ACCESS_TOKEN }}');

  for (const [label, index] of [
    ['dependency install', installIndex],
    ['current-main revalidation', revalidateIndex],
    ['schema witness', schemaWitnessIndex],
    ['Supabase token injection', secretIndex],
  ]) {
    assert.notEqual(index, -1, `${label} must exist`);
  }

  assert.ok(
    installIndex < revalidateIndex && revalidateIndex < schemaWitnessIndex,
    'Current main must be revalidated after target-controlled setup and immediately before the secret-backed witness',
  );
  assert.ok(
    schemaWitnessIndex < secretIndex,
    'The Production token must remain scoped to the schema-witness step only',
  );
});

test('post-apply Open Bip witness requires a true catalog result and records no raw metadata', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sekret-open-bip-catalog-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const evidencePath = path.join(tmp, 'evidence.json');
  const migrations = [{ version: CURRENT_MAIN_SCHEMA_HEAD, name: 'latest' }];
  for (const value of [undefined, null, false, 'true', true]) {
    const run = verifySupabaseProductionSchema({
      config: { token: 'synthetic-test-token', projectRef: 'tbsevonvegdnlyjgplmm', evidencePath },
      repositoryMigrations: migrations,
      requireOpenBipCatalog: true,
      fetchImpl: async (url, request) => {
        assert.match(url, /\/database\/query$/);
        const body = JSON.parse(request.body);
        assert.equal(body.read_only, true);
        assert.match(body.query, /as open_bip_catalog_verified/);
        return fakeResponse({ body: [{
          ...historyRow(migrations),
          open_bip_catalog_verified: value,
          raw_fixture: 'redacted-fixture-row',
        }] });
      },
    });
    if (value === true) assert.equal((await run).verified, true);
    else await assert.rejects(run, /SUPABASE_OPEN_BIP_CATALOG_AUTHORIZATION_DRIFT/);
    const text = fs.readFileSync(evidencePath, 'utf8');
    const result = JSON.parse(text);
    assert.equal(result.openBipCatalogRequired, true);
    assert.equal(result.openBipCatalogVerified, value === true);
    assert.equal(result.verified, value === true);
    assert.doesNotMatch(text, /redacted-fixture-row|synthetic-test-token/);
  }
});

test('Open Bip catalog success cannot override authenticated-only or PUBLIC-role policy drift', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sekret-combined-authorization-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const migrations = [{ version: CURRENT_MAIN_SCHEMA_HEAD, name: 'latest' }];
  const evidencePath = path.join(tmp, 'evidence.json');
  const expectedCircle = CIRCLE_AUTH_POLICY_REQUIREMENTS.length;
  const cases = [
    { circle: expectedCircle, publicRoles: 0, catalog: true, error: null },
    { circle: expectedCircle - 1, publicRoles: 0, catalog: true, error: /SUPABASE_CIRCLE_POLICY_ROLE_DRIFT/ },
    { circle: expectedCircle, publicRoles: 1, catalog: true, error: /SUPABASE_PUBLIC_POLICY_ROLE_DRIFT/ },
    { circle: expectedCircle, publicRoles: 0, catalog: false, error: /SUPABASE_OPEN_BIP_CATALOG_AUTHORIZATION_DRIFT/ },
  ];
  for (const scenario of cases) {
    const run = verifySupabaseProductionSchema({
      config: { token: 'synthetic-test-token', projectRef: 'tbsevonvegdnlyjgplmm', evidencePath },
      repositoryMigrations: migrations,
      requireCircleAuthState: true,
      requirePublicRoleState: true,
      requireOpenBipCatalog: true,
      fetchImpl: async (_url, request) => {
        const body = JSON.parse(request.body);
        assert.equal(body.read_only, true);
        assert.match(body.query, /as circle_authenticated_policy_count/);
        assert.match(body.query, /as public_role_policy_count/);
        assert.match(body.query, /as open_bip_catalog_verified/);
        return fakeResponse({ body: [{
          ...historyRow(migrations),
          circle_authenticated_policy_count: scenario.circle,
          public_role_policy_count: scenario.publicRoles,
          open_bip_catalog_verified: scenario.catalog,
        }] });
      },
    });
    if (scenario.error) await assert.rejects(run, scenario.error);
    else assert.equal((await run).verified, true);
    const evidence = JSON.parse(fs.readFileSync(evidencePath, 'utf8'));
    assert.equal(evidence.verified, !scenario.error);
    assert.equal(evidence.openBipCatalogVerified, scenario.catalog);
  }
});
