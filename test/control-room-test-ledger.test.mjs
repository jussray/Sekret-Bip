import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aggregateTestLedger,
  CheckSnapshotUnstableError,
  fetchAllCheckRuns,
  fetchExactHeadEvidence,
  workflowStartupFailureChecks,
  observeExactHeadChecks,
  assertLedgerMergeReady,
  buildTestLedger,
  classifyObservation,
  classifyProviderAuthority,
  githubActionsJobId,
  githubJson,
  isRetryableGithubResponse,
  isRetryableGithubStatus,
  manifestExcludedCheckNames,
  mapCheckState,
  reconcileGithubActionsCheckRuns,
  selectLatestChecks,
} from '../scripts/control-room-test-ledger.mjs';

const SHA = '22a5f0ba9d55eeb97d6aaa88e876f77a97e5a440';
const BIP_SUPABASE = 'tbsevonvegdnlyjgplmm';
const FOREIGN_SUPABASE = 'jvmbhralyktmdlvglrxk';

function check(overrides = {}) {
  return {
    id: 1,
    name: 'Repository Truth Gate',
    status: 'completed',
    conclusion: 'success',
    head_sha: SHA,
    started_at: '2026-08-04T20:00:00Z',
    completed_at: '2026-08-04T20:01:00Z',
    details_url: 'https://github.com/jussray/Sekret-Bip/actions/runs/1',
    app: {slug: 'github-actions', name: 'GitHub Actions'},
    ...overrides,
  };
}

function response(status, body = '{}', payload = {}, headers = {}) {
  const normalizedHeaders = new Map(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]),
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {get: (name) => normalizedHeaders.get(String(name).toLowerCase()) ?? null},
    text: async () => body,
    json: async () => payload,
  };
}

test('maps provider states without false green', () => {
  assert.equal(mapCheckState(check()), 'passed');
  assert.equal(mapCheckState(check({conclusion: 'skipped'})), 'skipped');
  assert.equal(mapCheckState(check({conclusion: 'neutral'})), 'skipped');
  assert.equal(mapCheckState(check({conclusion: 'failure'})), 'failed');
  assert.equal(mapCheckState(check({status: 'in_progress', conclusion: null})), 'running');
  assert.equal(mapCheckState(check({status: 'queued', conclusion: null})), 'queued');
  assert.equal(mapCheckState(check({status: 'completed', conclusion: null})), 'unknown');
});

test('extracts GitHub Actions job IDs only from canonical job details URLs', () => {
  assert.equal(
    githubActionsJobId('https://github.com/jussray/Sekret-Bip/actions/runs/39798827561/job/119893375614'),
    '119893375614',
  );
  assert.equal(githubActionsJobId('https://github.com/jussray/Sekret-Bip/actions/runs/39798827561'), null);
  assert.equal(githubActionsJobId('https://example.com/jussray/Sekret-Bip/actions/runs/1/job/2'), null);
  assert.equal(githubActionsJobId('not-a-url'), null);
});

test('reconciles a stale running GitHub Actions check from the completed Actions job', async () => {
  const stale = check({
    id: 119893375614,
    name: 'Discover repo-native tests and enforce critical workflow authority',
    status: 'in_progress',
    conclusion: null,
    completed_at: null,
    details_url: 'https://github.com/jussray/Sekret-Bip/actions/runs/39798827561/job/119893375614',
  });
  const reconciled = await reconcileGithubActionsCheckRuns([stale], {
    repository: 'jussray/Sekret-Bip',
    token: 'redacted-token',
    fetchJob: async (jobId) => {
      assert.equal(jobId, '119893375614');
      return {
        id: 119893375614,
        head_sha: SHA,
        check_run_url: 'https://api.github.com/repos/jussray/Sekret-Bip/check-runs/119893375614',
        status: 'completed',
        conclusion: 'success',
        steps: [{status: 'completed', conclusion: 'success'}],
        completed_at: '2026-10-22T14:58:05Z',
      };
    },
  });
  assert.equal(reconciled[0].status, 'completed');
  assert.equal(reconciled[0].conclusion, 'success');
  assert.equal(reconciled[0].completed_at, '2026-10-22T14:58:05Z');
  assert.equal(reconciled[0]._reconciledFromActionsJob, true);
  assert.equal(mapCheckState(reconciled[0]), 'passed');
});

test('keeps a pending check when a completed Actions job has the wrong identity', async () => {
  const stale = check({
    id: 991, status: 'in_progress', conclusion: null,
    details_url: 'https://github.com/jussray/Sekret-Bip/actions/runs/123/job/456',
  });
  const exact = {
    id: 456, head_sha: SHA, status: 'completed', conclusion: 'success',
    steps: [{status: 'completed', conclusion: 'success'}],
    check_run_url: 'https://api.github.com/repos/jussray/Sekret-Bip/check-runs/991',
  };
  for (const mismatch of [
    { id: 457 },
    { head_sha: 'a'.repeat(40) },
    { head_sha: undefined },
    { check_run_url: exact.check_run_url.replace('/991', '/992') },
    { check_run_url: exact.check_run_url.replace('jussray/Sekret-Bip', 'example/other') },
  ]) {
    const [observed] = await reconcileGithubActionsCheckRuns([stale], {
      repository: 'jussray/Sekret-Bip', token: 'synthetic',
      fetchJob: async () => ({...exact, ...mismatch}),
    });
    assert.equal(observed, stale);
    assert.equal(mapCheckState(observed), 'running');
  }
});

test('does not promote an exact success with absent, null, empty or skipped-only steps', async () => {
  const stale = check({
    id: 991, status: 'in_progress', conclusion: null,
    details_url: 'https://github.com/jussray/Sekret-Bip/actions/runs/123/job/456',
  });
  const exact = {
    id: 456, head_sha: SHA, status: 'completed', conclusion: 'success',
    check_run_url: 'https://api.github.com/repos/jussray/Sekret-Bip/check-runs/991',
  };
  for (const steps of [undefined, null, [], [{status: 'completed', conclusion: 'skipped'}]]) {
    const [observed] = await reconcileGithubActionsCheckRuns([stale], {
      repository: 'jussray/Sekret-Bip', token: 'synthetic',
      fetchJob: async () => ({...exact, steps}),
    });
    assert.equal(observed, stale);
    assert.equal(mapCheckState(observed), 'running');
  }
  const [failed] = await reconcileGithubActionsCheckRuns([stale], {
    repository: 'jussray/Sekret-Bip', token: 'synthetic',
    fetchJob: async () => ({...exact, conclusion: 'startup_failure', steps: []}),
  });
  assert.equal(mapCheckState(failed), 'failed');
});

test('reconciliation fails closed when Actions job state is unavailable or still running', async () => {
  const stale = check({
    status: 'in_progress',
    conclusion: null,
    details_url: 'https://github.com/jussray/Sekret-Bip/actions/runs/123/job/456',
  });
  const stillRunning = await reconcileGithubActionsCheckRuns([stale], {
    repository: 'jussray/Sekret-Bip',
    token: 'redacted-token',
    fetchJob: async () => ({status: 'in_progress', conclusion: null}),
  });
  assert.equal(stillRunning[0].status, 'in_progress');

  const unavailable = await reconcileGithubActionsCheckRuns([stale], {
    repository: 'jussray/Sekret-Bip',
    token: 'redacted-token',
    fetchJob: async () => { throw new Error('provider unavailable'); },
  });
  assert.equal(unavailable[0].status, 'in_progress');
  assert.equal(unavailable[0].conclusion, null);
});
test('classifies Supabase check authority against the repository-owned project', () => {
  const canonical = classifyProviderAuthority(check({
    name: 'Supabase Preview',
    app: {slug: 'supabase', name: 'Supabase'},
    details_url: `https://supabase.com/dashboard/project/${BIP_SUPABASE}`,
  }));
  assert.deepEqual(canonical, {
    providerAuthority: 'canonical-target',
    providerTarget: BIP_SUPABASE,
    expectedProviderTarget: BIP_SUPABASE,
    authorityDisposition: null,
    blockReason: null,
  });

  const foreign = classifyProviderAuthority(check({
    name: 'Supabase Preview',
    app: {slug: 'supabase', name: 'Supabase'},
    details_url: `https://supabase.com/dashboard/project/${FOREIGN_SUPABASE}`,
  }));
  assert.deepEqual(foreign, {
    providerAuthority: 'foreign-target',
    providerTarget: FOREIGN_SUPABASE,
    expectedProviderTarget: BIP_SUPABASE,
    authorityDisposition: 'blocked',
    blockReason: 'supabase_project_mismatch',
  });

  assert.deepEqual(classifyProviderAuthority(check()), {
    providerAuthority: 'not-applicable',
    providerTarget: null,
    expectedProviderTarget: null,
    authorityDisposition: null,
    blockReason: null,
  });
});

test('keeps every latest exact-head lane and excludes the observer', () => {
  const checks = selectLatestChecks([
    check({id: 1, name: 'Repository Truth Gate', completed_at: '2026-08-04T20:01:00Z'}),
    check({id: 2, name: 'Repository Truth Gate', conclusion: 'failure', completed_at: '2026-08-04T20:02:00Z'}),
    check({id: 3, name: 'Product Design Playwright Proof'}),
    check({id: 4, name: 'Cloudflare Pages', app: {slug: 'cloudflare-pages'}}),
    check({id: 5, name: 'Publish exact-head test ledger'}),
    check({id: 6, name: 'Foreign SHA', head_sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'}),
  ], SHA, 'Publish exact-head test ledger');

  assert.deepEqual(checks.map((item) => item.name), [
    'Cloudflare Pages',
    'Product Design Playwright Proof',
    'Repository Truth Gate',
  ]);
  assert.equal(checks.find((item) => item.name === 'Repository Truth Gate')?.state, 'failed');
  assert.equal(checks.every((item) => item.headSha === SHA), true);
});

test('selected foreign Supabase check records explicit blocked authority evidence', () => {
  const checks = selectLatestChecks([
    check({
      name: 'Supabase Preview',
      app: {slug: 'supabase', name: 'Supabase'},
      conclusion: 'failure',
      details_url: `https://supabase.com/dashboard/project/${FOREIGN_SUPABASE}`,
    }),
  ], SHA);

  assert.equal(checks[0].state, 'failed');
  assert.equal(checks[0].providerAuthority, 'foreign-target');
  assert.equal(checks[0].providerTarget, FOREIGN_SUPABASE);
  assert.equal(checks[0].expectedProviderTarget, BIP_SUPABASE);
  assert.equal(checks[0].authorityDisposition, 'blocked');
  assert.equal(checks[0].blockReason, 'supabase_project_mismatch');
});

test('aggregates failed, pending, warning, unknown, and passed distinctly', () => {
  assert.equal(aggregateTestLedger([]).state, 'unknown');
  assert.equal(aggregateTestLedger([{state: 'passed'}]).state, 'passed');
  assert.equal(aggregateTestLedger([{state: 'passed'}, {state: 'skipped'}]).state, 'warning');
  assert.equal(aggregateTestLedger([{state: 'running'}]).state, 'pending');
  assert.equal(aggregateTestLedger([{state: 'failed'}, {state: 'passed'}]).state, 'failed');
});

test('observation stops on a repeated decisive failure even when another check is still running', () => {
  const checks = [{name: 'Supabase Preview', state: 'failed'}, {name: 'Production Witness', state: 'running'}];
  const fingerprint = JSON.stringify(checks.map((item) => ['github-actions', item.name, item.state]));

  assert.equal(classifyObservation({
    checks,
    oldEnough: true,
    fingerprint,
    previousFingerprint: fingerprint,
  }), 'decisive-failure');
  assert.equal(classifyObservation({
    checks,
    oldEnough: false,
    fingerprint,
    previousFingerprint: fingerprint,
  }), 'observing');
});

test('observation requires all checks terminal before declaring stable success', () => {
  const running = [{name: 'Playwright', state: 'running'}];
  const runningFingerprint = JSON.stringify(running.map((item) => ['github-actions', item.name, item.state]));
  assert.equal(classifyObservation({
    checks: running,
    oldEnough: true,
    fingerprint: runningFingerprint,
    previousFingerprint: runningFingerprint,
  }), 'observing');

  const passed = [{name: 'Playwright', state: 'passed'}];
  const passedFingerprint = JSON.stringify(passed.map((item) => ['github-actions', item.name, item.state]));
  assert.equal(classifyObservation({
    checks: passed,
    oldEnough: true,
    fingerprint: passedFingerprint,
    previousFingerprint: passedFingerprint,
  }), 'stable');
});

test('builds a sanitized exact-SHA repository-local ledger', () => {
  const checks = selectLatestChecks([check()], SHA);
  const ledger = buildTestLedger({
    repository: 'jussray/Sekret-Bip',
    sha: SHA.toUpperCase(),
    branch: 'main',
    runId: '30950000000',
    checks,
    observedAt: new Date('2026-08-04T20:05:00Z'),
  });

  assert.equal(ledger.commitSha, SHA);
  assert.equal(ledger.aggregate.state, 'passed');
  assert.equal(ledger.source.includesAllDiscoveredChecks, true);
  assert.equal(ledger.source.excludesObserverCheck, true);
  assert.equal(JSON.stringify(ledger).includes('token'), false);
});

test('fails closed when the observation window expires with a running exact-head check and no decisive failure', () => {
  const checks = selectLatestChecks([
    check({name: 'Cloudflare Pages', status: 'in_progress', conclusion: null}),
  ], SHA);
  const ledger = buildTestLedger({
    repository: 'jussray/Sekret-Bip',
    sha: SHA,
    branch: 'fix/ledger-authority',
    runId: '31984861035',
    checks,
    observerState: 'window-expired',
  });

  assert.equal(ledger.aggregate.state, 'pending');
  assert.throws(
    () => assertLedgerMergeReady(ledger, 'artifacts/test-ledger.json'),
    /did not reach a stable terminal state/,
  );
});

test('reports foreign Supabase binding before generic exact-head failure', () => {
  const checks = selectLatestChecks([
    check({
      name: 'Supabase Preview',
      app: {slug: 'supabase', name: 'Supabase'},
      conclusion: 'failure',
      details_url: `https://supabase.com/dashboard/project/${FOREIGN_SUPABASE}`,
    }),
  ], SHA);
  const ledger = buildTestLedger({
    repository: 'jussray/Sekret-Bip',
    sha: SHA,
    branch: 'main',
    runId: '31984861035',
    checks,
    observerState: 'decisive-failure',
  });

  assert.equal(ledger.aggregate.state, 'failed');
  assert.throws(
    () => assertLedgerMergeReady(ledger),
    new RegExp(`foreign project\\. Expected ${BIP_SUPABASE}, observed ${FOREIGN_SUPABASE}\\. BLOCKED: external integration misbound`),
  );
});

test('reports decisive exact-head failures before generic observation timeout state', () => {
  const checks = selectLatestChecks([
    check({name: 'Supabase Preview', conclusion: 'failure'}),
    check({id: 2, name: 'Production Witness', status: 'in_progress', conclusion: null}),
  ], SHA);
  const ledger = buildTestLedger({
    repository: 'jussray/Sekret-Bip',
    sha: SHA,
    branch: 'main',
    runId: '31984861035',
    checks,
    observerState: 'decisive-failure',
  });

  assert.equal(ledger.aggregate.state, 'failed');
  assert.throws(
    () => assertLedgerMergeReady(ledger),
    /Exact-head check failures remain/,
  );
});

test('fails closed when a stable terminal exact-head check failed', () => {
  const checks = selectLatestChecks([
    check({name: 'Repository Truth Gate', conclusion: 'failure'}),
  ], SHA);
  const ledger = buildTestLedger({
    repository: 'jussray/Sekret-Bip',
    sha: SHA,
    branch: 'main',
    runId: '31984861035',
    checks,
    observerState: 'stable',
  });

  assert.equal(ledger.aggregate.state, 'failed');
  assert.throws(
    () => assertLedgerMergeReady(ledger),
    /Exact-head check failures remain/,
  );
});

test('rejects an otherwise successful Supabase check whose project is unresolved', () => {
  const checks = selectLatestChecks([
    check({
      name: 'Supabase Preview',
      app: {slug: 'supabase'},
      details_url: 'https://supabase.com/dashboard',
    }),
  ], SHA);
  const ledger = buildTestLedger({
    repository: 'jussray/Sekret-Bip', sha: SHA, branch: 'main',
    checks, observerState: 'stable',
  });
  assert.equal(ledger.aggregate.counts.passed, 1);
  assert.equal(checks[0].authorityDisposition, 'blocked');
  assert.throws(() => assertLedgerMergeReady(ledger), /Supabase check target is unresolved/);
});

test('rejects noncanonical Supabase URL origins and embedded userinfo', () => {
  const route = `/dashboard/project/${BIP_SUPABASE}`;
  for (const details_url of [
    `http://supabase.com${route}`,
    `ftp://supabase.com${route}`,
    `https://supabase.com:8443${route}`,
    `https://example@supabase.com${route}`,
  ]) {
    const checks = selectLatestChecks([check({name: 'Supabase Preview', app: {slug: 'supabase'}, details_url})], SHA);
    assert.equal(checks[0].providerAuthority, 'unknown-target');
    assert.throws(() => assertLedgerMergeReady(buildTestLedger({repository: 'jussray/Sekret-Bip', sha: SHA, branch: 'main', checks, observerState: 'stable'})), /Supabase check target is unresolved/);
  }
  assert.equal(classifyProviderAuthority(check({app: {slug: 'supabase'}, details_url: `https://supabase.com:443${route}/branches`})).providerAuthority, 'canonical-target');
});

test('accepts an otherwise successful Supabase check bound to the canonical project', () => {
  const checks = selectLatestChecks([
    check({
      name: 'Supabase Preview',
      app: {slug: 'supabase'},
      details_url: `https://supabase.com/dashboard/project/${BIP_SUPABASE}`,
    }),
  ], SHA);
  const ledger = buildTestLedger({
    repository: 'jussray/Sekret-Bip', sha: SHA, branch: 'main',
    checks, observerState: 'stable',
  });
  assert.equal(assertLedgerMergeReady(ledger), ledger);
});

test('allows stable terminal success with intentionally skipped checks', () => {
  const checks = selectLatestChecks([
    check({name: 'Repository Truth Gate'}),
    check({id: 2, name: 'Supabase Preview', conclusion: 'skipped'}),
  ], SHA);
  const ledger = buildTestLedger({
    repository: 'jussray/Sekret-Bip',
    sha: SHA,
    branch: 'main',
    runId: '31984861035',
    checks,
    observerState: 'stable',
  });

  assert.equal(ledger.aggregate.state, 'warning');
  assert.equal(assertLedgerMergeReady(ledger), ledger);
});

test('classifies only evidenced 403 rate limits as retryable', () => {
  assert.equal(isRetryableGithubStatus(502), true);
  assert.equal(isRetryableGithubStatus(401), false);
  assert.equal(isRetryableGithubResponse(response(403, '{}', {}, {'retry-after': '2'})), true);
  assert.equal(isRetryableGithubResponse(response(403, '{}', {}, {'x-ratelimit-remaining': '0'})), true);
  assert.equal(isRetryableGithubResponse(response(403, '{}')), false);
});

test('bounds provider requests and transport retry delay without following redirects', async () => {
  let calls = 0;
  const delays = [];
  const requests = [];
  const payload = await githubJson('https://api.github.test/check-runs', 'redacted-token', {
    maxAttempts: 2,
    baseDelayMs: 100,
    maxDelayMs: 20,
    sleepImpl: async delay => delays.push(delay),
    fetchImpl: async (_url, options) => {
      requests.push(options);
      calls += 1;
      if (calls === 1) throw new Error('transport failure');
      return response(200, '{}', {check_runs: []});
    },
  });
  assert.deepEqual(payload, {check_runs: []});
  assert.equal(calls, 2);
  assert.deepEqual(delays, [20]);
  for (const request of requests) {
    assert.ok(request.signal instanceof AbortSignal);
    assert.equal(request.redirect, 'error');
  }
  assert.notEqual(requests[0].signal, requests[1].signal);
});

test('retries transient GitHub provider errors and returns the recovered payload', async () => {
  let calls = 0;
  const delays = [];
  const payload = await githubJson('https://api.github.test/check-runs', 'redacted-token', {
    maxAttempts: 4,
    baseDelayMs: 10,
    sleepImpl: async (delay) => delays.push(delay),
    fetchImpl: async () => {
      calls += 1;
      if (calls < 3) return response(502, '{"message":"Server Error"}');
      return response(200, '{}', {check_runs: [{id: 1}]});
    },
  });

  assert.equal(calls, 3);
  assert.deepEqual(delays, [10, 20]);
  assert.deepEqual(payload, {check_runs: [{id: 1}]});
});

test('retries a rate-limited 403 without retrying ordinary authorization 403s', async () => {
  let rateLimitedCalls = 0;
  const rateLimitedDelays = [];
  const payload = await githubJson('https://api.github.test/check-runs', 'redacted-token', {
    maxAttempts: 3,
    baseDelayMs: 10,
    maxDelayMs: 5_000,
    sleepImpl: async (delay) => rateLimitedDelays.push(delay),
    fetchImpl: async () => {
      rateLimitedCalls += 1;
      if (rateLimitedCalls === 1) {
        return response(403, '{"message":"secondary rate limit"}', {}, {'retry-after': '2'});
      }
      return response(200, '{}', {check_runs: []});
    },
  });

  assert.equal(rateLimitedCalls, 2);
  assert.deepEqual(rateLimitedDelays, [2_000]);
  assert.deepEqual(payload, {check_runs: []});

  let authCalls = 0;
  await assert.rejects(
    githubJson('https://api.github.test/check-runs', 'redacted-token', {
      maxAttempts: 3,
      baseDelayMs: 10,
      sleepImpl: async () => assert.fail('ordinary 403 must not sleep/retry'),
      fetchImpl: async () => {
        authCalls += 1;
        return response(403, '{"message":"Resource not accessible by integration"}');
      },
    }),
    /GitHub check lookup failed \(403\) after 1 attempt\(s\)/,
  );
  assert.equal(authCalls, 1);
});

test('retries when a successful response body fails during JSON consumption', async () => {
  let calls = 0;
  const delays = [];
  const payload = await githubJson('https://api.github.test/check-runs', 'redacted-token', {
    maxAttempts: 3,
    baseDelayMs: 10,
    sleepImpl: async (delay) => delays.push(delay),
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        return {
          ...response(200),
          json: async () => { throw new Error('socket closed while reading body'); },
        };
      }
      return response(200, '{}', {check_runs: [{id: 2}]});
    },
  });

  assert.equal(calls, 2);
  assert.deepEqual(delays, [10]);
  assert.deepEqual(payload, {check_runs: [{id: 2}]});
});

test('retries when an error response body fails during text consumption', async () => {
  let calls = 0;
  const delays = [];
  const payload = await githubJson('https://api.github.test/check-runs', 'redacted-token', {
    maxAttempts: 3,
    baseDelayMs: 10,
    sleepImpl: async (delay) => delays.push(delay),
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) {
        return {
          ...response(502),
          text: async () => { throw new Error('socket closed while reading error body'); },
        };
      }
      return response(200, '{}', {check_runs: [{id: 3}]});
    },
  });

  assert.equal(calls, 2);
  assert.deepEqual(delays, [10]);
  assert.deepEqual(payload, {check_runs: [{id: 3}]});
});

test('does not retry non-transient authentication failures', async () => {
  let calls = 0;
  const delays = [];

  await assert.rejects(
    githubJson('https://api.github.test/check-runs', 'redacted-token', {
      maxAttempts: 4,
      baseDelayMs: 10,
      sleepImpl: async (delay) => delays.push(delay),
      fetchImpl: async () => {
        calls += 1;
        return response(401, '{"message":"Bad credentials"}');
      },
    }),
    /GitHub check lookup failed \(401\) after 1 attempt\(s\)/,
  );

  assert.equal(calls, 1);
  assert.deepEqual(delays, []);
});

test('bounded retries still fail closed when transient provider errors persist', async () => {
  let calls = 0;
  const delays = [];

  await assert.rejects(
    githubJson('https://api.github.test/check-runs', 'redacted-token', {
      maxAttempts: 3,
      baseDelayMs: 5,
      sleepImpl: async (delay) => delays.push(delay),
      fetchImpl: async () => {
        calls += 1;
        return response(502, '{"message":"Server Error"}');
      },
    }),
    /GitHub check lookup failed \(502\) after 3 attempt\(s\)/,
  );

  assert.equal(calls, 3);
  assert.deepEqual(delays, [5, 10]);
});

test('newer queued check attempt supersedes an older completed check on the same exact head', () => {
  const older = check({id: '9007199254740992', completed_at: '2026-08-04T20:10:00Z'});
  const newer = check({id: '9007199254740993', status: 'queued', conclusion: null, started_at: null, completed_at: null});
  for (const runs of [[older, newer], [newer, older]]) {
    const checks = selectLatestChecks(runs, SHA);
    assert.equal(checks.length, 1);
    assert.equal(checks[0].id, newer.id);
    assert.equal(checks[0].state, 'queued');
    assert.equal(aggregateTestLedger(checks).state, 'pending');
  }
});

test('newer failed check supersedes older success regardless of completion order', () => {
  const older = check({id: 101, completed_at: '2026-08-04T20:15:00Z'});
  const newer = check({id: 102, conclusion: 'failure', completed_at: '2026-08-04T20:10:00Z'});
  for (const runs of [[older, newer], [newer, older]]) {
    const checks = selectLatestChecks(runs, SHA);
    assert.equal(checks[0].id, '102');
    assert.equal(checks[0].state, 'failed');
  }
});

test('paginates complete check-run snapshots and preserves all provider IDs', async () => {
  const runs = Array.from({ length: 101 }, (_, i) => check({ id: i + 1 }));
  const fetched = await fetchAllCheckRuns({
    repository: 'jussray/Sekret-Bip', sha: SHA, token: 'test-token',
    getJson: async (url) => ({
      total_count: runs.length,
      check_runs: url.searchParams.get('page') === '1' ? runs.slice(0, 100) : runs.slice(100),
    }),
  });
  assert.equal(fetched.length, 101);
  assert.equal(new Set(fetched.map(({ id }) => id)).size, 101);
});

test('refuses partial, duplicate, malformed, and saturated check-run snapshots', async () => {
  const base = { repository: 'jussray/Sekret-Bip', sha: SHA, token: 'test-token', sleepImpl: async () => {} };
  await assert.rejects(fetchAllCheckRuns({
    ...base, getJson: async () => ({ total_count: 3, check_runs: [check({ id: 1 })] }),
  }), /incomplete/u);
  await assert.rejects(fetchAllCheckRuns({
    ...base, getJson: async () => ({ check_runs: [check({ id: 1 })] }),
  }), /invalid or incomplete shape/u);
  const first = Array.from({ length: 100 }, (_, i) => check({ id: i + 1 }));
  await assert.rejects(fetchAllCheckRuns({
    ...base,
    getJson: async (url) => ({
      total_count: 101,
      check_runs: url.searchParams.get('page') === '1' ? first : [check({ id: 1 })],
    }),
  }), /duplicate IDs/u);
  await assert.rejects(fetchAllCheckRuns({
    ...base, getJson: async () => ({
      total_count: 1000, check_runs: first,
    }),
  }), /1000-record limit/u);
});

test('re-enumerates all pages after a transient duplicate from a moving GitHub check set', async () => {
  const first = Array.from({length: 100}, (_, i) => check({id: i + 1}));
  let snapshot = 0;
  const delays = [];
  const fetched = await fetchAllCheckRuns({
    repository: 'jussray/Sekret-Bip', sha: SHA, token: 'test-token',
    getJson: async (url) => {
      if (url.searchParams.get('page') === '1') {
        snapshot += 1;
        return {total_count: 101, check_runs: first};
      }
      return {total_count: 101, check_runs: [check({id: snapshot === 1 ? 100 : 101})]};
    },
    sleepImpl: async (ms) => { delays.push(ms); },
  });
  assert.equal(snapshot, 2);
  assert.deepEqual(delays, [250]);
  assert.equal(fetched.length, 101);
  assert.equal(new Set(fetched.map(({id}) => id)).size, 101);
});

test('does not accept changing provider totals across pages as an exact-head snapshot', async () => {
  const first = Array.from({length: 100}, (_, i) => check({id: i + 1}));
  let snapshot = 0;
  const delays = [];
  const fetched = await fetchAllCheckRuns({
    repository: 'jussray/Sekret-Bip', sha: SHA, token: 'test-token',
    getJson: async (url) => {
      if (url.searchParams.get('page') === '1') {
        snapshot += 1;
        return {total_count: 101, check_runs: first};
      }
      return {total_count: snapshot === 1 ? 102 : 101, check_runs: [check({id: 101})]};
    },
    sleepImpl: async (ms) => { delays.push(ms); },
  });
  assert.equal(snapshot, 2);
  assert.deepEqual(delays, [250]);
  assert.equal(fetched.length, 101);
});

test('an unstable final snapshot invalidates prior green evidence and fails closed', async () => {
  let clock = 0;
  let reads = 0;
  const receipts = [];
  await assert.rejects(observeExactHeadChecks({
    GITHUB_REPOSITORY: 'jussray/Sekret-Bip', EXPECTED_HEAD_SHA: SHA,
    GITHUB_TOKEN: 'fixture', CONTROL_ROOM_LEDGER_TIMEOUT_MS: '30',
    CONTROL_ROOM_LEDGER_POLL_MS: '10', CONTROL_ROOM_LEDGER_MINIMUM_MS: '0',
  }, {
    now: () => clock, sleepImpl: async ms => { clock += ms; },
    fetchRuns: async () => {
      if (++reads === 1) return [check()];
      throw new CheckSnapshotUnstableError('moving page boundary');
    },
    reconcileRuns: async runs => runs,
    writeLedgerImpl: (_path, ledger) => receipts.push(ledger),
  }), /No complete current exact-head snapshot/);
  assert.equal(receipts.at(-1).aggregate.state, 'unknown');
  assert.equal(receipts.at(-1).source.includesAllDiscoveredChecks, false);
  assert.deepEqual(receipts.at(-1).checks, []);
});

test('a complete snapshot must be observed again after unstable pagination', async () => {
  let clock = 0;
  let reads = 0;
  const receipts = [];
  const result = await observeExactHeadChecks({
    GITHUB_REPOSITORY: 'jussray/Sekret-Bip', EXPECTED_HEAD_SHA: SHA,
    GITHUB_TOKEN: 'fixture', CONTROL_ROOM_LEDGER_TIMEOUT_MS: '100',
    CONTROL_ROOM_LEDGER_POLL_MS: '10', CONTROL_ROOM_LEDGER_MINIMUM_MS: '0',
  }, {
    now: () => clock, sleepImpl: async ms => { clock += ms; },
    fetchRuns: async () => {
      if (++reads === 2) throw new CheckSnapshotUnstableError('moving page boundary');
      return [check()];
    },
    reconcileRuns: async runs => runs,
    writeLedgerImpl: (_path, ledger) => receipts.push(ledger),
  });
  assert.equal(reads, 4);
  assert.equal(receipts[1].aggregate.state, 'unknown');
  assert.equal(result.runner.observerState, 'stable');
  assert.equal(result.aggregate.state, 'passed');
});

test('non-retryable snapshot failure also overwrites previous evidence before propagating', async () => {
  let clock = 0;
  let reads = 0;
  const receipts = [];
  await assert.rejects(observeExactHeadChecks({
    GITHUB_REPOSITORY: 'jussray/Sekret-Bip', EXPECTED_HEAD_SHA: SHA,
    GITHUB_TOKEN: 'fixture', CONTROL_ROOM_LEDGER_TIMEOUT_MS: '100',
    CONTROL_ROOM_LEDGER_POLL_MS: '10', CONTROL_ROOM_LEDGER_MINIMUM_MS: '0',
  }, {
    now: () => clock, sleepImpl: async ms => { clock += ms; },
    fetchRuns: async () => {
      if (++reads === 1) return [check()];
      throw new Error('invalid provider response');
    },
    reconcileRuns: async runs => runs,
    writeLedgerImpl: (_path, ledger) => receipts.push(ledger),
  }), /invalid provider response/);
  assert.equal(receipts.at(-1).aggregate.state, 'unknown');
  assert.equal(receipts.at(-1).source.includesAllDiscoveredChecks, false);
});

test('enumerates a complete provider snapshot and refuses incomplete, duplicate or malformed pages', async () => {
  const args = {repository: 'jussray/Sekret-Bip', sha: SHA, token: 'synthetic', sleepImpl: async () => {}};
  const row = (id) => ({id, head_sha: SHA});
  assert.deepEqual(await fetchAllCheckRuns({...args, getJson: async () => ({
    total_count: 2, check_runs: [row(1), row(2)],
  })}), [row(1), row(2)]);
  await assert.rejects(fetchAllCheckRuns({...args, getJson: async () => ({
    total_count: 2, check_runs: [row(1)],
  })}), CheckSnapshotUnstableError);
  await assert.rejects(fetchAllCheckRuns({...args, getJson: async () => ({
    total_count: 2, check_runs: [row(1), row(1)],
  })}), /duplicate IDs/);
  await assert.rejects(fetchAllCheckRuns({...args, getJson: async () => ({
    check_runs: [],
  })}), /invalid or incomplete shape/);
});

test('re-enumerates moving page boundaries rather than deduplicating partial proof', async () => {
  const row = (id) => ({id, head_sha: SHA});
  const firstPage = Array.from({length: 100}, (_, i) => row(i + 1));
  let calls = 0;
  const result = await fetchAllCheckRuns({
    repository: 'jussray/Sekret-Bip', sha: SHA, token: 'synthetic',
    sleepImpl: async () => {},
    getJson: async (url) => {
      calls += 1;
      if (calls === 1) return {total_count: 101, check_runs: firstPage};
      if (calls === 2) return {total_count: 102, check_runs: [row(100), row(101)]};
      if (url.searchParams.get('page') === '1') return {total_count: 101, check_runs: firstPage};
      return {total_count: 101, check_runs: [row(101)]};
    },
  });
  assert.equal(calls, 4);
  assert.equal(result.length, 101);
  assert.equal(new Set(result.map((item) => item.id)).size, 101);
});

test('incomplete provider snapshots cannot satisfy ledger acceptance even with stale green checks', () => {
  const ledger = buildTestLedger({
    repository: 'jussray/Sekret-Bip', sha: SHA, branch: 'main', runId: 'synthetic',
    checks: selectLatestChecks([check()], SHA),
    observerState: 'stable', snapshotComplete: false,
  });
  assert.equal(ledger.source.includesAllDiscoveredChecks, false);
  assert.throws(() => assertLedgerMergeReady(ledger), /snapshot is incomplete/);
});

test('snapshot retry uses a fixed privacy-safe event code', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../scripts/control-room-test-ledger.mjs', import.meta.url), 'utf8');
  assert.match(source, /console\.warn\('CONTROL_ROOM_CHECK_SNAPSHOT_UNSTABLE'\)/);
  assert.doesNotMatch(source, /console\.warn\('Check-run snapshot unstable/);
});

test('reconciliation failure invalidates the previous snapshot before propagating', async () => {
  for (const mode of ['throw', 'invalid-shape']) {
    let clock = 0;
    let reconciliations = 0;
    const receipts = [];
    await assert.rejects(observeExactHeadChecks({
      GITHUB_REPOSITORY: 'jussray/Sekret-Bip', EXPECTED_HEAD_SHA: SHA,
      GITHUB_TOKEN: 'fixture', CONTROL_ROOM_LEDGER_TIMEOUT_MS: '100',
      CONTROL_ROOM_LEDGER_POLL_MS: '10', CONTROL_ROOM_LEDGER_MINIMUM_MS: '0',
    }, {
      now: () => clock, sleepImpl: async ms => { clock += ms; },
      fetchRuns: async () => [check()],
      reconcileRuns: async runs => {
        if (++reconciliations === 1) return runs;
        if (mode === 'throw') throw new Error('fixture reconciliation failed');
        return null;
      },
      writeLedgerImpl: (_path, ledger) => receipts.push(ledger),
    }), /fixture reconciliation failed|CONTROL_ROOM_RECONCILIATION_INVALID/);
    assert.equal(receipts[0].aggregate.state, 'passed');
    assert.equal(receipts.at(-1).aggregate.state, 'unknown');
    assert.equal(receipts.at(-1).source.includesAllDiscoveredChecks, false);
    assert.deepEqual(receipts.at(-1).checks, []);
    assert.throws(() => assertLedgerMergeReady(receipts.at(-1)));
  }
});

test('a twin-event success at exact head supersedes a jobless workflow startup failure', async () => {
  const startup = {id: 101, workflow_id: 10, name: 'PR Continuity', event: 'pull_request_target',
    path: '.github/workflows/pr-continuity.yml', head_branch: 'fix/ledger', head_sha: SHA,
    status: 'completed', conclusion: 'startup_failure'};
  const green = {...startup, id: 102, event: 'pull_request', conclusion: 'success'};
  const rows = await fetchExactHeadEvidence({repository: 'jussray/Sekret-Bip', sha: SHA,
    token: 'synthetic', getJson: async url => url.pathname.endsWith('/check-runs')
      ? {total_count: 1, check_runs: [check()]}
      : {total_count: 2, workflow_runs: [startup, green]}});
  const checks = selectLatestChecks(rows, SHA);
  assert.equal(checks.find(row => row.app === 'github-actions-workflow'), undefined);
  assert.doesNotThrow(() => assertLedgerMergeReady(buildTestLedger({repository: 'jussray/Sekret-Bip',
    sha: SHA, checks, observerState: 'stable'})));
  assert.deepEqual(workflowStartupFailureChecks([startup, {...startup, id: 103, conclusion: 'success'}],
    SHA, 'jussray/Sekret-Bip'), []);
  assert.deepEqual(workflowStartupFailureChecks([{...startup, path: '.github/workflows/control-room-test-ledger.yml'}],
    SHA, 'jussray/Sekret-Bip'), []);
  assert.deepEqual(workflowStartupFailureChecks([{...startup, id: 104, workflow_id: 30,
    name: 'Control Room Test Ledger CI', event: 'pull_request',
    path: '.github/workflows/control-room-test-ledger-ci.yml',
    status: 'in_progress', conclusion: null, run_attempt: 2}],
    SHA, 'jussray/Sekret-Bip'), []);
});

test('a later-completed twin success supersedes startup failure even when the failed run has a higher id', () => {
  const startup = {id: 900, workflow_id: 10, name: 'PR Continuity', event: 'pull_request_target',
    path: '.github/workflows/pr-continuity.yml', head_branch: 'fix/ledger', head_sha: SHA,
    status: 'completed', conclusion: 'startup_failure', run_attempt: 1,
    run_started_at: '2027-01-01T01:45:44Z', created_at: '2027-01-01T01:45:44Z',
    updated_at: '2027-01-01T01:45:44Z'};
  const green = {...startup, id: 899, event: 'pull_request', conclusion: 'success',
    updated_at: '2027-01-01T01:46:27Z'};
  assert.deepEqual(workflowStartupFailureChecks([startup, green], SHA, 'jussray/Sekret-Bip'), []);
});

test('a startup failure with no twin success remains preserved', () => {
  const startup = {id: 201, workflow_id: 20, name: 'Merge Membrane', event: 'pull_request_target',
    path: '.github/workflows/github-merge-membrane.yml', head_branch: 'fix/ledger', head_sha: SHA,
    status: 'completed', conclusion: 'startup_failure'};
  const checks = workflowStartupFailureChecks([startup], SHA, 'jussray/Sekret-Bip');
  assert.equal(checks.length, 1);
  assert.equal(mapCheckState(checks[0]), 'failed');
  // A twin lane that did not succeed does not supersede either.
  const twinSkipped = {...startup, id: 202, event: 'pull_request', conclusion: 'skipped'};
  assert.equal(workflowStartupFailureChecks([startup, twinSkipped], SHA, 'jussray/Sekret-Bip').length, 1);
});

test('a real failure is never superseded by a twin-event success', () => {
  const startup = {id: 301, workflow_id: 10, name: 'PR Continuity', event: 'pull_request_target',
    path: '.github/workflows/pr-continuity.yml', head_branch: 'fix/ledger', head_sha: SHA,
    status: 'completed', conclusion: 'startup_failure'};
  const green = {...startup, id: 302, event: 'pull_request', conclusion: 'success'};
  const realFailure = {...startup, id: 303, conclusion: 'failure'};
  const checks = workflowStartupFailureChecks([startup, green, realFailure], SHA, 'jussray/Sekret-Bip');
  assert.equal(checks.length, 1);
  assert.match(checks[0].details_url, /\/301$/);
});

test('an incomplete workflow-run snapshot cannot corroborate green checks', async () => {
  await assert.rejects(fetchExactHeadEvidence({repository: 'jussray/Sekret-Bip', sha: SHA,
    token: 'synthetic', getJson: async url => url.pathname.endsWith('/check-runs')
      ? {total_count: 1, check_runs: [check()]}
      : {total_count: 1, workflow_runs: []}}), /Incomplete, duplicate or mismatched/);
});

test('rejects a complete count with foreign or missing check-run SHA', async () => {
  const base = {repository: 'jussray/Sekret-Bip', sha: SHA, token: 'synthetic', sleepImpl: async () => {}};
  for (const invalid of [check({id: 2, head_sha: 'a'.repeat(40)}), check({id: 2, head_sha: undefined})]) {
    await assert.rejects(fetchAllCheckRuns({...base, getJson: async () => ({
      total_count: 2, check_runs: [check({id: 1}), invalid],
    })}), CheckSnapshotUnstableError);
  }
});

test('retries a foreign-head snapshot and returns only the corrected complete response', async () => {
  let calls = 0;
  const delays = [];
  const result = await fetchAllCheckRuns({
    repository: 'jussray/Sekret-Bip', sha: SHA, token: 'synthetic',
    sleepImpl: async ms => delays.push(ms),
    getJson: async () => ({
      total_count: 2, check_runs: [check({id: 1}), check({id: 2, head_sha: ++calls === 1 ? 'a'.repeat(40) : SHA})],
    }),
  });
  assert.deepEqual(result, [check({id: 1}), check({id: 2})]);
  assert.equal(calls, 2);
  assert.deepEqual(delays, [250]);
});

test('queued, skipped or cancelled retries do not erase an exact-head startup failure', () => {
  const failed = {id: 501, workflow_id: 10, name: 'PR Continuity', event: 'pull_request_target',
    path: '.github/workflows/pr-continuity.yml', head_branch: 'fix/ledger', head_sha: SHA,
    status: 'completed', conclusion: 'startup_failure'};
  for (const next of [
    {...failed, id: 502, status: 'queued', conclusion: null},
    {...failed, id: 503, conclusion: 'skipped'},
    {...failed, id: 504, conclusion: 'cancelled'},
  ]) {
    const checks = workflowStartupFailureChecks([next, failed], SHA, 'jussray/Sekret-Bip');
    assert.equal(checks.length, 1);
    assert.notEqual(mapCheckState(checks[0]), 'passed');
    assert.notEqual(mapCheckState(checks[0]), 'skipped');
    assert.match(checks[0].details_url, /\/501$/);
  }
  assert.deepEqual(workflowStartupFailureChecks([failed, {...failed, id: 505, conclusion: 'success'}],
    SHA, 'jussray/Sekret-Bip'), []);
});

test('a pending workflow retry remains visible before any check-run is scheduled', () => {
  const retry = {id: 600, workflow_id: 30, name: 'Merge Membrane', event: 'pull_request_target',
    path: '.github/workflows/github-merge-membrane.yml', head_branch: 'fix/ledger', head_sha: SHA,
    run_attempt: 2, status: 'in_progress', conclusion: null};
  const [result] = workflowStartupFailureChecks([retry], SHA, 'jussray/Sekret-Bip');
  assert.ok(result);
  assert.equal(mapCheckState(result), 'running');
  assert.match(result.details_url, /\/600$/);
});

test('manifest workflowStartupName exclusion clears only the startup record', () => {
  const excluded = manifestExcludedCheckNames({source: {excludedChecks: [
    {workflowStartupName: 'GitHub Merge Membrane'},
    {checkName: 'Exact Name Gate'},
  ]}});
  const startup = {id: 700, name: 'Workflow startup: GitHub Merge Membrane (pull_request_target, workflow 42)',
    head_sha: SHA, status: 'completed', conclusion: 'startup_failure',
    app: {slug: 'github-actions-workflow'}};
  const realJob = {id: 701, name: 'merge-membrane', head_sha: SHA,
    status: 'completed', conclusion: 'failure', app: {slug: 'github-actions'}};
  const exact = {id: 702, name: 'Exact Name Gate', head_sha: SHA,
    status: 'completed', conclusion: 'failure', app: {slug: 'github-actions'}};
  const selected = selectLatestChecks([startup, realJob, exact], SHA, '', excluded);
  assert.deepEqual(selected.map((entry) => entry.name), ['merge-membrane']);
  assert.equal(selected[0].state, 'failed');
});

test('Marketplace SSO identifies a claimed target without granting provider authority', () => {
  const url = (ref) => 'https://vercel.com/api/marketplace/sso?product_id=supabase&resource_id=' + ref;
  const run = (details_url) => check({app:{slug:'supabase'}, conclusion:'skipped', details_url});
  const canonical = classifyProviderAuthority(run(url(BIP_SUPABASE)));
  assert.equal(canonical.providerTarget, BIP_SUPABASE);
  assert.equal(canonical.providerAuthority, 'unknown-target');
  assert.equal(canonical.authorityDisposition, 'blocked');
  assert.equal(classifyProviderAuthority(run(url(FOREIGN_SUPABASE))).providerAuthority, 'foreign-target');
  assert.equal(classifyProviderAuthority(run(url(BIP_SUPABASE)+'&resource_id='+FOREIGN_SUPABASE)).providerTarget, null);
  assert.equal(classifyProviderAuthority(run(url(BIP_SUPABASE).replace('vercel.com','vercel.com.example.org'))).providerTarget, null);
});

test('startup failure and pending retry on distinct branches cannot collapse into one check', () => {
  const failed = {id: 701, workflow_id: 10, name: 'PR Continuity', event: 'pull_request_target',
    path: '.github/workflows/pr-continuity.yml', head_branch: 'fix/one', head_sha: SHA,
    status: 'completed', conclusion: 'startup_failure'};
  const pending = {...failed, id: 702, head_branch: 'fix/two', run_attempt: 2,
    status: 'in_progress', conclusion: null};
  const rows = workflowStartupFailureChecks([failed, pending], SHA, 'jussray/Sekret-Bip');
  const selected = selectLatestChecks(rows, SHA);
  assert.equal(selected.length, 2);
  assert.deepEqual(selected.map(row => row.state).sort(), ['failed', 'running']);
  assert.throws(() => assertLedgerMergeReady(buildTestLedger({repository: 'jussray/Sekret-Bip',
    sha: SHA, checks: selected, observerState: 'stable'})));
  const bothFailed = selectLatestChecks(workflowStartupFailureChecks([
    failed, {...failed, id: 703, head_branch: 'fix/two'},
  ], SHA, 'jussray/Sekret-Bip'), SHA);
  assert.equal(bothFailed.length, 2);
  assert.ok(bothFailed.every(row => row.state === 'failed'));
  const recovered = selectLatestChecks(workflowStartupFailureChecks([
    failed, {...failed, id: 703, head_branch: 'fix/two'},
    {...failed, id: 704, conclusion: 'success'},
  ], SHA, 'jussray/Sekret-Bip'), SHA);
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].id, '703');
  assert.equal(recovered[0].state, 'failed');
});

test('startup recovery follows attempt start chronology even when the successful rerun has a lower run ID', () => {
  const repo = 'jussray/Sekret-Bip';
  const failure = {id: 900, workflow_id: 10, name: 'PR Continuity', event: 'pull_request_target',
    path: '.github/workflows/pr-continuity.yml', head_branch: 'fix/ledger', head_sha: SHA,
    status: 'completed', conclusion: 'startup_failure', run_attempt: 1,
    run_started_at: '2026-12-12T10:00:00Z'};
  const recovery = {...failure, id: 899, run_attempt: 2, conclusion: 'success',
    run_started_at: '2026-12-12T10:02:00Z'};
  for (const runs of [[failure, recovery], [recovery, failure]]) {
    assert.deepEqual(workflowStartupFailureChecks(runs, SHA, repo), []);
  }
  const skipped = {...failure, id: 901, conclusion: 'skipped', run_started_at: '2026-12-12T10:03:00Z'};
  assert.deepEqual(workflowStartupFailureChecks([failure, recovery, skipped], SHA, repo), []);
  const pending = {...skipped, status: 'in_progress', conclusion: null};
  assert.equal(mapCheckState(workflowStartupFailureChecks([failure, recovery, pending], SHA, repo)[0]), 'running');
  const freshFailure = {...skipped, conclusion: 'startup_failure'};
  assert.equal(workflowStartupFailureChecks([failure, recovery, freshFailure], SHA, repo)[0].id, '901');
  assert.deepEqual(workflowStartupFailureChecks([failure, {...recovery, event: 'pull_request'}], SHA, repo), []);
  const olderTwin = {...recovery, event: 'pull_request', run_started_at: '2026-12-12T09:59:00Z'};
  assert.equal(workflowStartupFailureChecks([failure, olderTwin], SHA, repo)[0].id, '900');
});


test('accepts only the provider-readback-bound Supabase marketplace installation', () => {
  const integration = 'icfg_v3CousBaJVAqOT9wXYPLhyR2';
  const url = 'https://vercel.com/api/marketplace/sso?product_id=supabase&resource_id=' + BIP_SUPABASE + '&integrationConfigurationId=' + integration;
  const app = {slug: 'supabase', id: 330661};
  const preview = (details_url, overrides = {}) => check({name: 'Supabase Preview', app, conclusion: 'skipped', details_url, ...overrides});
  const selected = selectLatestChecks([preview(url)], SHA);
  assert.equal(selected[0].providerAuthority, 'canonical-target');
  assert.equal(selected[0].state, 'skipped');
  assert.equal(selected[0].authorityDisposition, null);
  for (const candidate of [
    preview(url.replace(integration, 'icfg_wrong')),
    preview(url + '&integrationConfigurationId=' + integration),
    preview(url, {app: {slug: 'supabase', id: 1}}),
    preview(url.replace('https://vercel.com', 'https://vercel.com.example.org')),
  ]) {
    assert.equal(classifyProviderAuthority(candidate).providerAuthority, 'unknown-target');
  }
  assert.equal(classifyProviderAuthority(preview(url.replace(BIP_SUPABASE, FOREIGN_SUPABASE))).providerAuthority, 'foreign-target');
  assert.equal(selectLatestChecks([preview(url, {conclusion: 'failure'})], SHA)[0].state, 'failed');
});
