import assert from 'node:assert/strict';
import test from 'node:test';
import { parseStrictNodeSummary, buildReceipt, SECURITY_CASES } from '../scripts/first-party-security-regression.mjs';

const sha = 'a'.repeat(40);
const digest = 'b'.repeat(64);
const counts = { tests: 1, pass: 1, fail: 0, cancelled: 0, skipped: 0, todo: 0 };
const records = () => SECURITY_CASES.map(({ path }) => ({
  path, counts, exitCode: 0, interrupted: false, sourceDigest: digest, outputDigest: digest,
}));
const summary = '# tests 1\n# suites 0\n# pass 1\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n';

test('strict security receipt parser accepts only one complete nonempty count summary', () => {
  assert.deepEqual(parseStrictNodeSummary(summary), counts);
  assert.equal(parseStrictNodeSummary(summary + summary), null);
  assert.equal(parseStrictNodeSummary(summary.replace('# skipped 0\n', '')), null);
  assert.equal(parseStrictNodeSummary(summary.replace('# tests 1', '# tests -1')), null);
});

test('first-party receipt never promotes local contract tests into DAST, deployment or external authority', () => {
  const r = buildReceipt({ head: sha, expectedHead: sha, clean: true, results: records() });
  assert.equal(r.state, 'PASSED_LOCAL_CONTRACTS');
  assert.equal(r.coverageClass, 'FIRST_PARTY_SECURITY_CONTRACT');
  assert.equal(r.dastCoverage, 'NOT_ESTABLISHED');
  assert.equal(r.providerEvidence, 'NOT_ESTABLISHED');
  assert.equal(r.executionAuthority, false);
  assert.equal(r.jobIdentity, null);
  assert.equal(r.subject.headSha, sha);
});

test('missing, duplicate, mismatched, skipped, failed, or interrupted proof remains blocked', () => {
  const make = (results, override = {}) => buildReceipt({
    head: sha, expectedHead: sha, clean: true, results, ...override,
  });
  const complete = records();
  assert.equal(make(complete.slice(1)).state, 'BLOCKED');
  assert.equal(make([...complete, complete[0]]).state, 'BLOCKED');
  assert.equal(make(complete, { expectedHead: 'c'.repeat(40) }).state, 'BLOCKED');
  assert.equal(make(complete, { clean: false }).state, 'BLOCKED');
  for (const patch of [
    { exitCode: 2 },
    { interrupted: true },
    { outputDigest: null },
    { counts: { ...counts, skipped: 1, pass: 0 } },
    { counts: { ...counts, fail: 1, pass: 0 } },
    { counts: { ...counts, pass: 0, tests: 0 } },
  ]) assert.equal(make([{ ...complete[0], ...patch }, ...complete.slice(1)]).state, 'BLOCKED');
});

test('hosted identifiers are metadata, not authenticated provider proof', () => {
  const r = buildReceipt({
    head: sha, expectedHead: sha, clean: true, results: records(),
    jobIdentity: { runId: '55', attempt: '2', job: 'local-regression', source: 'DECLARED_GITHUB_ENV' },
  });
  assert.equal(r.jobIdentity.runId, '55');
  assert.equal(r.jobIdentity.source, 'DECLARED_GITHUB_ENV');
  assert.equal(r.providerEvidence, 'NOT_ESTABLISHED');
});

test('unexpected job metadata and non-string digests never enter the receipt', () => {
  const r = buildReceipt({
    head: sha, expectedHead: sha, clean: true, results: records(),
    jobIdentity: { runId: '55', attempt: '2', job: 'local-regression',
      source: 'DECLARED_GITHUB_ENV', unexpected: 'private-marker' },
  });
  assert.equal(r.state, 'BLOCKED');
  assert.equal(r.jobIdentity, null);
  assert.doesNotMatch(JSON.stringify(r), /private-marker/);
  const modified = records();
  modified[0].sourceDigest = [digest];
  const invalid = buildReceipt({ head: sha, expectedHead: sha, clean: true, results: modified });
  assert.equal(invalid.state, 'BLOCKED');
  assert.equal(invalid.cases[0].sourceDigest, null);
});
