import assert from 'node:assert/strict';
import test from 'node:test';

import {
  PRODUCTION_MIGRATION_VERSIONS,
  PRODUCTION_PROJECT_REF,
  PRODUCTION_LEDGER_OBSERVED_AT,
  assertProductionMigrationCoverage,
} from '../scripts/verify-supabase-production-ledger.mjs';

test('repository covers the observed production Supabase migration ledger exactly by version', () => {
  assert.equal(PRODUCTION_PROJECT_REF, 'tbsevonvegdnlyjgplmm');
  assert.equal(PRODUCTION_LEDGER_OBSERVED_AT, '2026-12-05');
  for (const version of ['20261020075835', '20261204225624', '20261204230802']) {
    assert.ok(PRODUCTION_MIGRATION_VERSIONS.includes(version), `provider-observed version missing: ${version}`);
  }
  assert.equal(PRODUCTION_MIGRATION_VERSIONS.length, 195);
  assert.equal(new Set(PRODUCTION_MIGRATION_VERSIONS).size, 195);

  const receipt = assertProductionMigrationCoverage();

  assert.equal(receipt.expectedProductionCount, 195);
  assert.deepEqual(receipt.missingProductionVersions, []);
  assert.deepEqual(receipt.duplicateLocalVersions, []);
});
