import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FEDERATED_PROOF_CONTRACT,
  createJussProofFromTestLedger,
} from '../scripts/control-room-juss-proof.mjs';

const SHA = '579342699fc7fb394cf9684643756cdc8c9342a8';
const RECEIPT_ID = '123e4567-e89b-42d3-a456-426614174000';
const ISSUED_AT = '2026-08-24T15:30:00.000Z';

function ledger(overrides = {}) {
  return {
    schemaVersion: 1,
    repository: 'jussray/Sekret-Bip',
    commitSha: SHA,
    branch: 'fix/example',
    generatedAt: ISSUED_AT,
    source: {
      provider: 'github-check-runs',
      exactRef: 'commit-sha',
      includesAllDiscoveredChecks: true,
    },
    runner: {
      provider: 'github-actions',
      observerState: 'stable',
    },
    aggregate: {
      state: 'passed',
      counts: {
        total: 3,
        passed: 3,
        failed: 0,
        queued: 0,
        running: 0,
        skipped: 0,
        unknown: 0,
      },
    },
    checks: [
      {
        name: 'Repository Truth',
        app: 'github-actions',
        state: 'passed',
        detailsUrl: 'https://github.com/jussray/Sekret-Bip/actions/runs/1',
      },
    ],
    ...overrides,
  };
}

test('normalizes an exact-head ledger into a sanitized juss-proof/v1 receipt', () => {
  const source = ledger();
  const receipt = createJussProofFromTestLedger(source, {
    receiptId: RECEIPT_ID,
    issuedAt: ISSUED_AT,
  });

  assert.equal(receipt.schema, FEDERATED_PROOF_CONTRACT);
  assert.equal(receipt.receiptId, RECEIPT_ID);
  assert.equal(receipt.project, 'jussray/Sekret-Bip');
  assert.deepEqual(receipt.authority, {
    provider: 'github',
    scope: 'repository',
    target: 'jussray/Sekret-Bip',
    mode: 'verify',
  });
  assert.deepEqual(receipt.exactTarget, {
    repository: 'jussray/Sekret-Bip',
    branch: 'fix/example',
    sha: SHA,
  });
  assert.equal(receipt.operation, 'exact_head_test_ledger');
  assert.equal(receipt.state, 'verified');
  assert.equal(receipt.nextAuthority, 'founder-control-room');
  assert.equal(receipt.evidence.length, 2);
  assert.equal(receipt.evidence[0].type, 'control_room_test_ledger');
  assert.match(receipt.evidence[0].sha256, /^[0-9a-f]{64}$/);
  assert.equal(receipt.evidence[1].type, 'github_check_aggregate');

  const serialized = JSON.stringify(receipt);
  assert.equal(serialized.includes('Repository Truth'), false);
  assert.equal(serialized.includes('actions/runs/1'), false);
});

test('maps warning ledgers to inferred rather than verified', () => {
  const source = ledger({
    aggregate: {
      state: 'warning',
      counts: {
        total: 3,
        passed: 2,
        failed: 0,
        queued: 0,
        running: 0,
        skipped: 1,
        unknown: 0,
      },
    },
  });

  const receipt = createJussProofFromTestLedger(source, {
    receiptId: RECEIPT_ID,
    issuedAt: ISSUED_AT,
  });
  assert.equal(receipt.state, 'inferred');
  assert.equal(receipt.evidence.every((item) => item.state === 'inferred'), true);
});

test('fails closed when exact commit identity is missing', () => {
  assert.throws(
    () => createJussProofFromTestLedger(ledger({commitSha: 'short'}), {
      receiptId: RECEIPT_ID,
      issuedAt: ISSUED_AT,
    }),
    /full 40-character SHA/,
  );
});

test('rejects inconsistent aggregate totals', () => {
  const source = ledger();
  source.aggregate.counts.total = 4;
  assert.throws(() => createJussProofFromTestLedger(source), /aggregate total mismatch/);
});

test('rejects a passing aggregate with skipped checks', () => {
  const source = ledger();
  source.aggregate.counts.passed = 2;
  source.aggregate.counts.skipped = 1;
  assert.throws(() => createJussProofFromTestLedger(source), /aggregate state mismatch/);
});

test('rejects a passing aggregate with no checks', () => {
  const source = ledger();
  source.aggregate.counts.total = 0;
  source.aggregate.counts.passed = 0;
  assert.throws(() => createJussProofFromTestLedger(source), /aggregate state mismatch/);
});

test('rejects unsafe integer check counts', () => {
  const source = ledger();
  source.aggregate.counts.total = 2 ** 53;
  source.aggregate.counts.passed = 2 ** 53;
  assert.throws(() => createJussProofFromTestLedger(source), /non-negative integer/);
});

test('keeps pending checks unknown in federated evidence', () => {
  const source = ledger();
  source.aggregate.state = 'pending';
  source.aggregate.counts.passed = 2;
  source.aggregate.counts.running = 1;
  assert.equal(createJussProofFromTestLedger(source).state, 'unknown');
});

test('failed ledger remains failed even with an exact matching release subject', () => {
  const source = ledger();
  source.aggregate.state = 'failed';
  source.aggregate.counts.passed = 2;
  source.aggregate.counts.failed = 1;
  const receipt = createJussProofFromTestLedger(source, {expectedRepository: source.repository, expectedSha: SHA});
  assert.equal(receipt.state, 'failed');
  assert.ok(receipt.evidence.every(item => item.state === 'failed'));
});

test('rejects a stale or wrong-project ledger before normalizing it', () => {
  assert.throws(() => createJussProofFromTestLedger(ledger(), {expectedSha: 'a'.repeat(40)}), /exact head mismatch/);
  assert.throws(() => createJussProofFromTestLedger(ledger(), {expectedRepository: 'jussray/THINK-TANK'}), /repository mismatch/);
  assert.throws(() => createJussProofFromTestLedger(ledger(), {expectedSha: 'main'}), /exact head mismatch/);
});

test('unstable observation cannot become verified federation evidence', () => {
  for (const observerState of ['observing', 'window-expired', undefined]) {
    const source = ledger({runner: {provider: 'github-actions', ...(observerState === undefined ? {} : {observerState})}});
    const receipt = createJussProofFromTestLedger(source);
    assert.equal(receipt.state, 'unknown');
    assert.ok(receipt.evidence.every(item => item.state === 'unknown'));
  }
});

test('incomplete or missing enumeration cannot produce positive federation evidence', () => {
  for (const includesAllDiscoveredChecks of [false, undefined]) {
    const source = ledger({source: {provider: 'github-check-runs', exactRef: 'commit-sha', ...(includesAllDiscoveredChecks === undefined ? {} : {includesAllDiscoveredChecks})}});
    assert.equal(createJussProofFromTestLedger(source).state, 'unknown');
  }
});

test('blocked provider authority cannot become verified federation evidence', () => {
  const source = ledger({checks: [{state: 'passed', authorityDisposition: 'blocked'}]});
  assert.equal(createJussProofFromTestLedger(source).state, 'unknown');
});

test('decisive failure remains failed when observation did not stabilize', () => {
  const source = ledger({runner: {observerState: 'decisive-failure'}});
  source.aggregate.state = 'failed';
  source.aggregate.counts.passed = 2;
  source.aggregate.counts.failed = 1;
  assert.equal(createJussProofFromTestLedger(source).state, 'failed');
});
