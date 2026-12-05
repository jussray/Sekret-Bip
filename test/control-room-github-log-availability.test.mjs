import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const HEAD = 'a'.repeat(40);
const ENTRY = fileURLToPath(new URL('../scripts/control-room-ingest-github-test-skips.mjs', import.meta.url));

// Stub only the external GitHub transport; execute the actual scanner and report writer.
function stubGitHub({ firstStatus, totalCount, cancellation, pagination }) {
  // This function is serialized with toString() and executed in a separate
  // child-process import. Keep every fixture dependency inside its own scope.
  const fixtureHead = 'a'.repeat(40);
  const bindJob = (job) => ({ run_id: 123, run_attempt: 1, head_sha: fixtureHead, status: 'completed', steps: [], ...job });
  const jobs = [
    bindJob({ id: 1, name: 'first', conclusion: 'failure' }),
    bindJob({ id: 2, name: 'second', conclusion: 'success' }),
    bindJob({ id: 3, name: 'known skip', conclusion: 'skipped' }),
  ];
  if (cancellation) jobs.push(bindJob({
    id: 4,
    name: 'cancelled proof',
    conclusion: 'cancelled',
    ...(cancellation === 'unknown'
      ? { steps: undefined }
      : { steps: cancellation === 'empty' ? [] : [{ number: 1, name: 'executed', status: 'completed', conclusion: 'cancelled' }] }),
  }));
  globalThis.fetch = async (url) => {
    const requestUrl = new URL(url);
    const pathname = requestUrl.pathname;
    if (pathname.endsWith('/actions/runs/123')) {
      return Response.json({
        id: 123,
        workflow_id: 77,
        run_attempt: 1,
        name: 'CI',
        head_branch: 'fixture-branch',
        head_sha: fixtureHead,
        status: 'completed',
        conclusion: 'failure',
        pull_requests: [],
      });
    }
    if (pathname.endsWith('/actions/runs/123/attempts/1')) {
      return Response.json({
        id: 123,
        workflow_id: 77,
        run_attempt: 1,
        name: 'CI',
        head_branch: 'fixture-branch',
        head_sha: fixtureHead,
        status: 'completed',
        conclusion: 'failure',
        pull_requests: [],
      });
    }
    if (pathname.endsWith('/branches/fixture-branch')) {
      return Response.json({ commit: { sha: fixtureHead } });
    }
    if (pathname.endsWith('/actions/runs/123/attempts/1/jobs')) {
      if (pagination) {
        const firstPage = [
          ...jobs,
          ...Array.from({ length: 97 }, (_, index) => bindJob({ id: index + 4, name: `proof ${index + 4}`, conclusion: 'success' })),
        ];
        const page = requestUrl.searchParams.get('page');
        return Response.json({
          total_count: 101,
          jobs: page === '2'
            ? (pagination === 'duplicate' ? firstPage : [bindJob({ id: 101, name: 'last proof', conclusion: 'success' })])
            : firstPage,
        });
      }
      return Response.json({ total_count: totalCount, jobs });
    }
    if (pathname.endsWith('/actions/jobs/1/logs')) {
      return new Response(firstStatus === 200 ? 'ordinary log' : 'untrusted-provider-body', { status: firstStatus });
    }
    if (pathname.endsWith('/actions/jobs/2/logs')) {
      return new Response('CONTROL_ROOM_TEST_SKIP_RECEIPT ' + JSON.stringify({ test_id: 'observed skip', reason: 'fixture' }));
    }
    if (pathname.endsWith('/actions/jobs/3/logs')) {
      return new Response('no log', { status: 404 });
    }
    if (cancellation && pathname.endsWith('/actions/jobs/4/logs')) {
      if (cancellation === 'empty') throw new Error('UNSTARTED_JOB_LOG_REQUEST');
      return new Response('no log', { status: 404 });
    }
    if (pagination && pathname.endsWith('/actions/jobs/101/logs')) {
      return new Response('CONTROL_ROOM_TEST_SKIP_RECEIPT ' + JSON.stringify({ test_id: 'last page skip', reason: 'fixture' }));
    }
    if (pagination && /\/actions\/jobs\/\d+\/logs$/.test(pathname)) return new Response('ordinary log');
    throw new Error('UNEXPECTED_FIXTURE_REQUEST');
  };
}

function runScanner(firstStatus, totalCount = 3, cancellation = null, pagination = null) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bip-log-evidence-'));
  try {
    const fixture = `(${stubGitHub.toString()})(${JSON.stringify({ firstStatus, totalCount, cancellation, pagination })})`;
    const result = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(fixture)}`, ENTRY], {
      cwd: root,
      env: {
        ...process.env,
        GITHUB_REPOSITORY: 'jussray/Sekret-Bip',
        GH_TOKEN: 'synthetic-fixture',
        CONTROL_ROOM_GITHUB_RUN_ID: '123',
        CONTROL_ROOM_GITHUB_RUN_ATTEMPT: '1',
        CONTROL_ROOM_GITHUB_HEAD_SHA: HEAD,
        CONTROL_ROOM_GITHUB_INGEST: '0',
      },
      encoding: 'utf8',
      timeout: 15000,
    });
    assert.ifError(result.error);
    const reportPath = path.join(root, 'reports', 'control-room', 'github-test-skips-latest.json');
    assert.ok(fs.existsSync(reportPath), 'scanner must write an evidence report even when a job log is unavailable');
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    assert.equal(report.head_sha, HEAD);
    assert.equal(report.skip_count, cancellation || pagination === 'complete' ? 3 : 2);
    assert.ok(report.observations.every((item) => item.authority === false && item.proof_satisfied === false));
    assert.doesNotMatch(result.stdout + result.stderr + JSON.stringify(report), /untrusted-provider-body/);
    return { status: result.status, report };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('missing non-skipped job logs preserve other skip witnesses and keep the gate failed', () => {
  for (const httpStatus of [404, 403, 503]) {
    const { status, report } = runScanner(httpStatus);
    assert.equal(status, 1);
    assert.equal(report.log_scan_complete, false);
    assert.deepEqual(report.unavailable_job_logs, [{ job_id: 1, http_status: httpStatus, reason_code: 'GITHUB_JOB_LOG_UNAVAILABLE' }]);
  }
});

test('known skipped jobs may have no logs without invalidating an otherwise complete scan', () => {
  const { status, report } = runScanner(200);
  assert.equal(status, 0);
  assert.equal(report.log_scan_complete, true);
  assert.deepEqual(report.unavailable_job_logs, []);
});

test('a truncated job listing cannot establish complete log evidence', () => {
  const { status, report } = runScanner(200, 4);
  assert.equal(status, 1);
  assert.equal(report.job_list_complete, false);
  assert.equal(report.log_scan_complete, false);
});

test('cancelled jobs with no executed steps produce a non-authorizing receipt without missing-log failure', () => {
  const { status, report } = runScanner(200, 4, 'empty');
  assert.equal(status, 0);
  assert.equal(report.log_scan_complete, true);
  assert.equal(report.job_cancelled_count, 1);
  assert.equal(report.marker_skip_count, 1);
  assert.equal(report.observations.find(item => item.classification === 'job_cancelled')?.proof_satisfied, false);
});

test('cancelled jobs with executed or unknown steps require log evidence', () => {
  for (const cancellation of ['partial', 'unknown']) {
    const { status, report } = runScanner(200, 4, cancellation);
    assert.equal(status, 1);
    assert.equal(report.log_scan_complete, false);
    assert.equal(report.job_cancelled_count, 1);
    assert.deepEqual(report.unavailable_job_logs, [{ job_id: 4, http_status: 404, reason_code: 'GITHUB_JOB_LOG_UNAVAILABLE' }]);
  }
});

test('all job pages are scanned before claiming complete evidence', () => {
  const { status, report } = runScanner(200, 101, null, 'complete');
  assert.equal(status, 0);
  assert.equal(report.job_list_complete, true);
  assert.equal(report.log_scan_complete, true);
  assert.ok(report.observations.some(item => item.test_id === 'last page skip'));
});

test('duplicate job pages fail closed and preserve observed evidence', () => {
  const { status, report } = runScanner(200, 101, null, 'duplicate');
  assert.equal(status, 1);
  assert.equal(report.job_list_complete, false);
  assert.equal(report.log_scan_complete, false);
});