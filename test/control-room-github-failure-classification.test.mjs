import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyCompletedAttempt,
  validateExactAttemptEvidence,
} from '../scripts/control-room-github-failure-classification.mjs';

const SHA = 'a'.repeat(40);
const baseRun = {
  id: 7,
  workflow_id: 9,
  run_attempt: 2,
  head_repository: { full_name: 'jussray/Sekret-Bip' },
  head_branch: 'feature',
  head_sha: SHA,
  name: 'Comfort Mode Exact-Head Gate',
  event: 'pull_request',
  status: 'completed',
  conclusion: 'failure',
};
const step = (overrides = {}) => ({
  number: 1,
  name: 'Run TypeScript',
  status: 'completed',
  conclusion: 'failure',
  ...overrides,
});
const job = (overrides = {}) => ({
  id: 11,
  run_id: 7,
  run_attempt: 2,
  head_sha: SHA,
  status: 'completed',
  conclusion: 'failure',
  name: 'type-check',
  steps: [step()],
  ...overrides,
});
const page = (jobs = [job()], overrides = {}) => ({
  total_count: jobs.length,
  jobs,
  ...overrides,
});

test('executed source failure stays non-authorizing', () => {
  const result = classifyCompletedAttempt(baseRun, page());
  assert.equal(result.disposition, 'executed-failure-review');
  for (const flag of ['mutationAuthorized', 'retryAuthorized', 'mergeAuthorized', 'deployAuthorized']) {
    assert.equal(result[flag], false);
  }
});

test('security and payment failures route away from generic code repair', () => {
  assert.equal(
    classifyCompletedAttempt(baseRun, page([job({ name: 'GitGuardian Security Checks' })])).disposition,
    'security-or-authority-review',
  );
  assert.equal(
    classifyCompletedAttempt(baseRun, page([job({ name: 'JussPay checkout contract' })])).disposition,
    'payment-review',
  );
});

test('zero-step, cancellation, skip, empty, and incomplete inventories remain distinct', () => {
  assert.equal(classifyCompletedAttempt(baseRun, page([job({ steps: [] })])).disposition, 'zero-step-failure-review');
  assert.equal(
    classifyCompletedAttempt(baseRun, page([job({ conclusion: 'cancelled', steps: [] })])).disposition,
    'interrupted-review',
  );
  assert.equal(
    classifyCompletedAttempt(baseRun, page([job({ conclusion: 'skipped', steps: [] })])).disposition,
    'conditional-job-review',
  );
  assert.equal(classifyCompletedAttempt(baseRun, page([])).disposition, 'workflow-no-jobs');
  assert.equal(classifyCompletedAttempt(baseRun, page([job()], { total_count: 2 })).disposition, 'evidence-missing');
});

test('exact attempt validation rejects reruns and moved heads', () => {
  const current = { ...baseRun, run_attempt: 3 };
  let result = validateExactAttemptEvidence({
    requestedRunId: 7,
    requestedAttempt: 2,
    requestedHeadSha: SHA,
    attemptRun: baseRun,
    latestRun: current,
    jobsPage: page(),
    currentHeadSha: SHA,
  });
  assert.equal(result.disposition, 'superseded-attempt');

  result = validateExactAttemptEvidence({
    requestedRunId: 7,
    requestedAttempt: 2,
    requestedHeadSha: SHA,
    attemptRun: baseRun,
    latestRun: baseRun,
    jobsPage: page(),
    currentHeadSha: 'b'.repeat(40),
  });
  assert.equal(result.disposition, 'historical-head');
});

test('exact attempt validation accepts only a fully bound current attempt', () => {
  const result = validateExactAttemptEvidence({
    requestedRunId: 7,
    requestedAttempt: 2,
    requestedHeadSha: SHA,
    attemptRun: baseRun,
    latestRun: baseRun,
    jobsPage: page(),
    currentHeadSha: SHA,
  });
  assert.equal(result.disposition, 'executed-failure-review');
  assert.equal(result.exactAttemptVerified, true);
  assert.equal(result.headCurrent, true);
});
