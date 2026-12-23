import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  RUNTIME_SCHEMA_WITNESS,
  evaluateRuntimeContractHealth,
  verifySupabaseRuntimeContractHealth,
} from '../scripts/verify-supabase-runtime-contract-health.mjs';

function healthyPayload(overrides = {}) {
  return {
    healthy: true,
    contracts: [{
      contractKey: 'consent_deletion_runtime_truth',
      expectedVersion: '20260715060000',
      actualVersion: '20260715060000',
      appliedAt: '2026-07-15T10:08:24.912161+00:00',
    }],
    missing: [],
    schemaWitness: {
      contractVersion: RUNTIME_SCHEMA_WITNESS.contractVersion,
      authorityFloorVersion: RUNTIME_SCHEMA_WITNESS.authorityFloorVersion,
      expectedHistorySha256: RUNTIME_SCHEMA_WITNESS.expectedHistorySha256,
      historySha256: RUNTIME_SCHEMA_WITNESS.expectedHistorySha256,
      expectedLiveMaxVersion: RUNTIME_SCHEMA_WITNESS.expectedLiveMaxVersion,
      liveMaxVersion: RUNTIME_SCHEMA_WITNESS.expectedLiveMaxVersion,
      expectedHistoryCount: RUNTIME_SCHEMA_WITNESS.expectedHistoryCount,
      historyCount: RUNTIME_SCHEMA_WITNESS.expectedHistoryCount,
      expectedPgjwtInstalled: true,
      pgjwtInstalled: true,
      expectedPgjwtVersion: '0.2.0',
      pgjwtVersion: '0.2.0',
      verified: true,
    },
    ...overrides,
  };
}

test('runtime schema witness accepts only the exact bounded fingerprint', () => {
  const evaluated = evaluateRuntimeContractHealth(healthyPayload());
  assert.equal(evaluated.verified, true);
  assert.equal(Object.values(evaluated.checks).every(Boolean), true);
});

test('requires one exact consent and deletion runtime contract even when other health fields pass', () => {
  const valid = healthyPayload().contracts[0];
  for (const contracts of [
    undefined,
    [],
    [{...valid, contractKey: 'unrelated'}],
    [{...valid, actualVersion: '20260715060001'}],
    [valid, valid],
    [{...valid, expectedVersion: 'wrong'}],
  ]) {
    const result = evaluateRuntimeContractHealth(healthyPayload({contracts}));
    assert.equal(result.checks.requiredContractVersion, false);
    assert.equal(result.verified, false);
  }
  assert.equal(evaluateRuntimeContractHealth(healthyPayload()).checks.requiredContractVersion, true);
});

test('distinguishes stale runtime expectations from reported observed schema fields without granting verification', () => {
  const payload = healthyPayload();
  payload.healthy = false;
  Object.assign(payload.schemaWitness, {
    expectedHistorySha256: '0'.repeat(64),
    expectedLiveMaxVersion: '20261020075835',
    expectedHistoryCount: 35,
    verified: false,
  });
  const result = evaluateRuntimeContractHealth(payload);
  assert.equal(result.verified, false);
  assert.deepEqual(result.diagnosis, {
    classification: 'runtime-expected-pins-mismatch',
    expectedPinsMatch: false,
    reportedObservedPinsMatch: true,
  });
});

test('missing or mismatched reported schema fields are not classified as matching', () => {
  for (const witness of [undefined, { ...healthyPayload().schemaWitness, historySha256: '0'.repeat(64) }]) {
    const result = evaluateRuntimeContractHealth(healthyPayload({ schemaWitness: witness }));
    assert.equal(result.verified, false);
    assert.equal(result.diagnosis.reportedObservedPinsMatch, false);
    assert.equal(result.diagnosis.classification, 'reported-observed-pins-mismatch-or-missing');
  }
});

test('matching pins do not override unhealthy runtime or missing contract proof', () => {
  const result = evaluateRuntimeContractHealth(healthyPayload({ healthy: false }));
  assert.equal(result.verified, false);
  assert.equal(result.diagnosis.classification, 'runtime-contract-unverified');
});

test('runtime schema witness fails closed when production migration history drifts', () => {
  const payload = healthyPayload();
  payload.schemaWitness.historySha256 = '0'.repeat(64);
  payload.schemaWitness.verified = false;
  payload.healthy = false;

  const evaluated = evaluateRuntimeContractHealth(payload);
  assert.equal(evaluated.verified, false);
  assert.equal(evaluated.checks.historySha256, false);
  assert.equal(evaluated.checks.schemaVerified, false);
});

test('runtime verifier writes inspectable evidence and rejects stale Edge Function contract', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sekret-runtime-schema-witness-'));
  const evidencePath = path.join(root, 'witness.json');
  const payload = healthyPayload();
  payload.schemaWitness.contractVersion = 'stale';
  payload.healthy = false;

  await assert.rejects(
    verifySupabaseRuntimeContractHealth({
      url: 'https://example.invalid/runtime-contract-health',
      evidencePath,
      fetchImpl: async () => new Response(JSON.stringify(payload), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      }),
    }),
    /SUPABASE_RUNTIME_SCHEMA_WITNESS_DRIFT/,
  );

  const evidence = JSON.parse(fs.readFileSync(evidencePath, 'utf8'));
  assert.equal(evidence.verified, false);
  assert.equal(evidence.status, 'drift');
  assert.equal(evidence.checks.contractVersion, false);
  assert.equal(evidence.diagnosis.classification, 'runtime-expected-pins-mismatch');
  assert.equal(evidence.diagnosis.reportedObservedPinsMatch, true);
});

test('runtime witness rejects the prior 35-record snapshot even when marked healthy', () => {
  const payload = healthyPayload();
  const oldDigest = [
    'a9d821c9dc9a545f', '21c33fe550ad7f2f', '2a858c1e0e14fade', '618b1623732f59f0',
  ].join('');
  Object.assign(payload.schemaWitness, {
    expectedHistorySha256: oldDigest,
    historySha256: oldDigest,
    expectedLiveMaxVersion: '20261020075835',
    liveMaxVersion: '20261020075835',
    expectedHistoryCount: 35,
    historyCount: 35,
  });

  const evaluated = evaluateRuntimeContractHealth(payload);
  assert.equal(evaluated.verified, false);
  for (const field of [
    'historySha256', 'expectedHistorySha256', 'liveMaxVersion',
    'expectedLiveMaxVersion', 'historyCount', 'expectedHistoryCount',
  ]) {
    assert.equal(evaluated.checks[field], false, field);
  }
});
