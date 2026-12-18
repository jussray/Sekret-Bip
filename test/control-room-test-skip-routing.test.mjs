import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  TEST_SKIP_MARKER,
  buildSkipObservation,
  parseNodeTapSkip,
  parseSkipMarker,
} from '../scripts/control-room-test-skips.mjs';

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

const HEAD_A = '1111111111111111111111111111111111111111';
const HEAD_B = '2222222222222222222222222222222222222222';

test('skip fingerprints and proof cookies are stable, exact-head bound, and non-authorizing', () => {
  const input = {
    repository: 'jussray/Sekret-Bip',
    headSha: HEAD_A,
    runner: 'node_test',
    command: 'node --test test/example.test.mjs',
    testId: 'provider contract',
    testFile: 'test/example.test.mjs',
    reason: 'PROVIDER_URL is required.',
    surface: 'local',
  };
  const first = buildSkipObservation(input);
  const repeat = buildSkipObservation(input);
  const moved = buildSkipObservation({ ...input, headSha: HEAD_B });

  assert.equal(first.fingerprint, repeat.fingerprint);
  assert.equal(first.proof_cookie, repeat.proof_cookie);
  assert.notEqual(first.fingerprint, moved.fingerprint);
  assert.notEqual(first.proof_cookie, moved.proof_cookie);
  assert.equal(first.classification, 'missing_prerequisite');
  assert.equal(first.authority, false);
  assert.equal(first.merge_authority, false);
  assert.equal(first.proof_satisfied, false);
  assert.equal(first.investigation_required, true);
  assert.equal(first.blocks_claimed_proof, true);
});

test('GitHub rebinds a log marker to trusted repository, head, workflow, run, and job evidence', () => {
  const untrusted = buildSkipObservation({
    repository: 'attacker/fake',
    headSha: HEAD_B,
    runner: 'playwright',
    testId: 'signup path',
    reason: 'LIVE_ONBOARDING_EMAIL is required.',
    surface: 'local',
  });
  const parsed = parseSkipMarker(`${TEST_SKIP_MARKER}${JSON.stringify(untrusted)}`, {
    repository: 'jussray/Sekret-Bip',
    headSha: HEAD_A,
    surface: 'github_actions',
    workflow: 'Live Signup Proof',
    runId: 123,
    job: 'readiness',
  });

  assert.equal(parsed.repository, 'jussray/Sekret-Bip');
  assert.equal(parsed.head_sha, HEAD_A);
  assert.equal(parsed.surface, 'github_actions');
  assert.equal(parsed.workflow, 'Live Signup Proof');
  assert.equal(parsed.run_id, '123');
  assert.equal(parsed.job, 'readiness');
  assert.equal(parsed.authority, false);
});

test('Node TAP skips are parsed without turning the skipped test into a passing witness', () => {
  assert.deepEqual(
    parseNodeTapSkip('ok 7 - Supabase fixture boundary # SKIP contract test skipped; missing env: SUPABASE_URL'),
    {
      testId: 'Supabase fixture boundary',
      reason: 'contract test skipped; missing env: SUPABASE_URL',
    },
  );
  assert.equal(parseNodeTapSkip('ok 8 - ordinary passing test'), null);
});

test('unit and browser runners emit durable skip receipts', () => {
  const unit = read('scripts/run-unit-tests.mjs');
  const reporter = read('scripts/control-room-playwright-skip-reporter.mjs');
  assert.match(unit, /--test-reporter=tap/);
  assert.match(unit, /test-skips-latest\.json/);
  assert.match(unit, /CONTROL_ROOM_TEST_SKIPS_REQUIRE_INVESTIGATION/);
  assert.match(reporter, /result\.status !== 'skipped'/);
  assert.match(reporter, /playwright-test-skips-latest\.json/);

  for (const config of [
    'playwright.config.ts',
    'playwright.production.config.ts',
    'playwright.live-onboarding.config.ts',
    'playwright.controlled-account.config.ts',
  ]) {
    assert.match(read(config), /control-room-playwright-skip-reporter\.mjs/);
  }
});

test('local Control Room warns on skip receipts and can publish each skip independently', () => {
  const local = read('scripts/control-room-local.js');
  const ingest = read('scripts/control-room-ingest-local-report.mjs');
  assert.match(local, /combined\.includes\(TEST_SKIP_MARKER\).*return 'warning'/s);
  assert.match(local, /Skipped tests are warning evidence, never silent green proof/);
  assert.match(ingest, /test-skips-latest\.json/);
  assert.match(ingest, /local_test_skipped/);
  assert.match(ingest, /p_fingerprint: item\.fingerprint/);
  assert.match(ingest, /proof_cookie: item\.proof_cookie/);
});

test('GitHub watcher scans successful, failed, and skipped launch-proof workflows for test skips', () => {
  const watcher = read('.github/workflows/control-room-github-failures.yml');
  const scanner = read('scripts/control-room-ingest-github-test-skips.mjs');
  for (const workflow of [
    'CI',
    'Quality Gate',
    'Playwright Smoke and Guardrails',
    'Production Smoke',
    'Live Signup Proof',
    'Controlled Account Cloud Comfort Proof',
    'Owned Bip Signup Proof',
  ]) {
    assert.match(watcher, new RegExp(workflow.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assert.match(watcher, /route-test-skips:/);
  assert.match(watcher, /control-room-ingest-github-test-skips\.mjs/);
  assert.match(scanner, /run\.conclusion === 'skipped'/);
  assert.match(scanner, /job\.conclusion === 'skipped'/);
  assert.match(scanner, /parseSkipMarker/);
  assert.match(scanner, /github-test-skips-latest\.json/);
  assert.match(scanner, /p_fingerprint: item\.fingerprint/);
  assert.match(scanner, /authority: false/);
  assert.match(scanner, /githubText\(pathname\)[\s\S]*headers: githubHeaders\(\)/);
  assert.doesNotMatch(scanner, /githubHeaders\('text\/plain'\)/);
});

test('cancelled GitHub jobs retain a non-authorizing receipt without demanding missing logs', () => {
  const scanner = read('scripts/control-room-ingest-github-test-skips.mjs');
  assert.match(scanner, /job\.conclusion === 'cancelled'/);
  assert.match(scanner, /classification: 'job_cancelled'/);
  assert.match(scanner, /no completed proof is established/);
  assert.match(scanner, /Array\.isArray\(job\.steps\) && job\.steps\.length === 0/);
  assert.match(scanner, /continue;\s*}\s*let logs = ''/);
  assert.match(scanner, /if \(!logScanComplete\)/);
  assert.match(scanner, /GITHUB_JOB_LOG_UNAVAILABLE/);
});


test('GitHub skip scanner binds observations to the exact run attempt and current head', () => {
  const scanner = read('scripts/control-room-ingest-github-test-skips.mjs');
  assert.match(scanner, /CONTROL_ROOM_GITHUB_RUN_ATTEMPT/);
  assert.match(scanner, /actions\/runs\/\$\{id\}\/attempts\/\$\{attempt\}/);
  assert.match(scanner, /attempts\/\$\{attempt\}\/jobs\?per_page=100&page=\$\{page\}/);
  assert.match(scanner, /currentHeadForRun/);
  assert.match(scanner, /requested_run_attempt/);
  assert.match(scanner, /current_blocker/);
  assert.match(scanner, /if \(shouldIngest && currentBlocker\)/);
  assert.match(scanner, /latestRun\.run_attempt > attempt/);
});

test('GitHub skip observations preserve run, attempt and job identity across all witnesses', () => {
  const base = {repository:'jussray/Sekret-Bip',headSha:HEAD_A,runner:'github_actions_job',command:'CI',testId:'job:matrix',reason:'skipped',classification:'job_skipped',surface:'github_actions',runId:123,runAttempt:1,jobId:456};
  const first = buildSkipObservation(base);
  for (const changed of [{jobId:457},{runAttempt:2},{runId:124}]) {
    const next = buildSkipObservation({...base,...changed});
    assert.notEqual(next.fingerprint,first.fingerprint);
    assert.notEqual(next.proof_cookie,first.proof_cookie);
    assert.equal(next.proof_satisfied,false);
  }
  assert.equal(buildSkipObservation({...base}).fingerprint,first.fingerprint);
  assert.equal(first.run_attempt,'1');
  assert.equal(first.job_id,'456');
  assert.equal(buildSkipObservation({...base,surface:'local'}).fingerprint,buildSkipObservation({...base,surface:'local',runId:null,runAttempt:null,jobId:null}).fingerprint);
});

test('untrusted log markers cannot supply provider attempt or job identity', () => {
  const marker = TEST_SKIP_MARKER + JSON.stringify({test_id:'witness',run_id:'999',run_attempt:999,job_id:999,authority:true});
  const trusted = {repository:'jussray/Sekret-Bip',headSha:HEAD_A,surface:'github_actions',workflow:'CI',runId:123,runAttempt:2,jobId:456,job:'matrix'};
  const first = parseSkipMarker(marker,trusted);
  assert.equal(first.run_id,'123');
  assert.equal(first.run_attempt,'2');
  assert.equal(first.job_id,'456');
  assert.equal(first.authority,false);
  assert.notEqual(parseSkipMarker(marker,{...trusted,jobId:457}).fingerprint,first.fingerprint);
  const absent = parseSkipMarker(marker,{repository:trusted.repository,headSha:HEAD_A,surface:'github_actions'});
  assert.equal(absent.run_id,null);
  assert.equal(absent.run_attempt,null);
  assert.equal(absent.job_id,null);
});
