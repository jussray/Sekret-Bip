import {
  buildSkipObservation,
  parseSkipMarker,
  writeSkipReport,
} from './control-room-test-skips.mjs';
import { githubStepSkipInputs } from './control-room-github-step-skips.mjs';

const root = process.cwd();
const repository = process.env.GITHUB_REPOSITORY || 'jussray/Sekret-Bip';
const githubToken = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const requestedRunId = process.env.CONTROL_ROOM_GITHUB_RUN_ID;
const requestedRunAttempt = process.env.CONTROL_ROOM_GITHUB_RUN_ATTEMPT || null;
const requestedHeadSha = process.env.CONTROL_ROOM_GITHUB_HEAD_SHA?.trim().toLowerCase() || null;
const shouldIngest = process.env.CONTROL_ROOM_GITHUB_INGEST === '1';
const supabaseUrl = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

function required(name, value) {
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function sanitizeRepository(value) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(value)) throw new Error('GITHUB_REPOSITORY must use owner/name format.');
  return value;
}

function githubHeaders(accept = 'application/vnd.github+json') {
  return {
    accept,
    authorization: `Bearer ${required('GH_TOKEN or GITHUB_TOKEN', githubToken)}`,
    'x-github-api-version': '2022-11-28',
    'user-agent': 'sekret-bip-control-room',
  };
}

async function githubJson(pathname) {
  const response = await fetch(`https://api.github.com${pathname}`, { headers: githubHeaders() });
  const body = await response.text();
  if (!response.ok) throw new Error(`GitHub ${response.status} ${response.statusText}: ${body.slice(0, 700)}`);
  return body ? JSON.parse(body) : null;
}

async function githubText(pathname) {
  const response = await fetch(`https://api.github.com${pathname}`, { headers: githubHeaders() });
  if (!response.ok) throw Object.assign(new Error('GITHUB_JOB_LOG_UNAVAILABLE'), { status: response.status });
  return response.text();
}

async function supabaseRequest(pathname, options = {}) {
  if (!shouldIngest) return null;
  const url = required('SUPABASE_URL (or EXPO_PUBLIC_SUPABASE_URL)', supabaseUrl);
  const key = required('SUPABASE_SECRET_KEY (legacy SUPABASE_SERVICE_ROLE_KEY accepted during migration)', serviceRoleKey);
  const response = await fetch(`${url.replace(/\/$/, '')}${pathname}`, {
    ...options,
    headers: {
      apikey: key,
      authorization: `Bearer ${key}`,
      'content-type': 'application/json',
      prefer: 'return=representation',
      ...(options.headers || {}),
    },
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Supabase ${response.status} ${response.statusText}: ${body.slice(0, 700)}`);
  return body ? JSON.parse(body) : null;
}

function runId() {
  const value = Number(required('CONTROL_ROOM_GITHUB_RUN_ID', requestedRunId));
  if (!Number.isInteger(value) || value <= 0) throw new Error('CONTROL_ROOM_GITHUB_RUN_ID must be a positive workflow run id.');
  return value;
}

function runAttempt(latestRun) {
  const value = Number(requestedRunAttempt || latestRun?.run_attempt);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error('CONTROL_ROOM_GITHUB_RUN_ATTEMPT must be a positive workflow run attempt.');
  }
  return value;
}

async function currentHeadForRun(repo, run) {
  const prNumber = run?.pull_requests?.[0]?.number;
  if (Number.isSafeInteger(prNumber) && prNumber > 0) {
    try {
      const pull = await githubJson(`/repos/${repo}/pulls/${prNumber}`);
      return pull?.head?.sha || null;
    } catch {
      return null;
    }
  }
  if (!run?.head_branch) return null;
  try {
    const branch = await githubJson(`/repos/${repo}/branches/${encodeURIComponent(run.head_branch)}`);
    return branch?.commit?.sha || null;
  } catch {
    return null;
  }
}

async function collectObservations(repo, run, jobs) {
  const trusted = {
    repository: repo,
    headSha: run.head_sha,
    surface: 'github_actions',
    workflow: run.name,
    runId: run.id,
    runAttempt: run.run_attempt,
  };
  const observations = [];
  const unavailableJobLogs = [];

  if (run.conclusion === 'skipped') {
    observations.push(buildSkipObservation({
      ...trusted,
      runner: 'github_actions_workflow',
      command: run.path || run.name,
      testId: `workflow:${run.name}`,
      reason: 'GitHub concluded the workflow skipped before its proof jobs executed.',
      classification: 'workflow_skipped',
    }));
  }

  for (const job of jobs) {
    const jobTrusted = { ...trusted, jobId: job.id };
    observations.push(...githubStepSkipInputs(job, jobTrusted, run.path || run.name).map(buildSkipObservation));
    if (job.conclusion === 'skipped') {
      observations.push(buildSkipObservation({
        ...jobTrusted,
        runner: 'github_actions_job',
        command: run.path || run.name,
        testId: `job:${job.name}`,
        reason: `GitHub job concluded skipped: ${job.name}.`,
        classification: 'job_skipped',
        job: job.name,
      }));
    }
    // A cancellation with an explicitly empty steps list did not execute
    // any steps. Other cancellations may have partial logs and must be scanned.
    if (job.conclusion === 'cancelled') {
      observations.push(buildSkipObservation({
        ...jobTrusted,
        runner: 'github_actions_job',
        command: run.path || run.name,
        testId: `job:${job.name}`,
        reason: `GitHub job concluded cancelled: ${job.name}; no completed proof is established.`,
        classification: 'job_cancelled',
        job: job.name,
      }));
      if (Array.isArray(job.steps) && job.steps.length === 0) continue;
    }
    let logs = '';
    try {
      logs = await githubText(`/repos/${repo}/actions/jobs/${job.id}/logs`);
    } catch (error) {
      if (job.conclusion !== 'skipped') {
        unavailableJobLogs.push({
          job_id: job.id,
          http_status: Number.isInteger(error?.status) ? error.status : null,
          reason_code: 'GITHUB_JOB_LOG_UNAVAILABLE',
        });
      }
      continue;
    }
    for (const line of logs.split(/\r?\n/)) {
      const observation = parseSkipMarker(line, { ...jobTrusted, job: job.name });
      if (observation) observations.push(observation);
    }
  }

  return {
    observations: [...new Map(observations.map((item) => [item.fingerprint, item])).values()],
    unavailableJobLogs,
  };
}

async function ingestObservation(item) {
  const metadata = {
    source: 'github_actions_test_skip',
    repository: item.repository,
    head_sha: item.head_sha,
    runner: item.runner,
    command: item.command,
    test_id: item.test_id,
    test_file: item.test_file,
    reason: item.reason,
    classification: item.classification,
    workflow: item.workflow,
    run_id: item.run_id,
    run_attempt: item.run_attempt,
    job_id: item.job_id,
    job: item.job,
    proof_cookie: item.proof_cookie,
    authority: false,
  };
  const inserted = await supabaseRequest('/rest/v1/audit_events', {
    method: 'POST',
    body: JSON.stringify({
      user_id: null,
      event_type: 'github_actions_test_skipped',
      screen: 'github-actions',
      severity: 'warning',
      message: `${item.test_id} was skipped on ${item.head_sha.slice(0, 12)} and requires investigation before it can count as proof.`,
      metadata,
      resolved: false,
    }),
  });
  const eventId = Array.isArray(inserted) ? inserted[0]?.id : inserted?.id;
  if (!eventId) throw new Error(`audit_events insert did not return an id for ${item.fingerprint}.`);
  await supabaseRequest('/rest/v1/rpc/upsert_control_room_issue', {
    method: 'POST',
    body: JSON.stringify({
      p_fingerprint: item.fingerprint,
      p_source: 'github_actions',
      p_category: 'test-skip',
      p_severity: 'warning',
      p_status: 'open',
      p_title: `Skipped proof witness: ${item.test_id}`,
      p_summary: `${item.reason} A skip is not a pass and cannot satisfy required exact-head proof.`,
      p_suggested_fix: 'Classify why the test skipped, restore any missing prerequisite or mark the witness inapplicable with explicit authority, then execute the required real path.',
      p_affected_surface: 'github-actions',
      p_affected_user_id: null,
      p_event_id: eventId,
      p_metadata: metadata,
    }),
  });
}

const repo = sanitizeRepository(repository);
const id = runId();
const latestRun = await githubJson(`/repos/${repo}/actions/runs/${id}`);
const attempt = runAttempt(latestRun);
const run = await githubJson(`/repos/${repo}/actions/runs/${id}/attempts/${attempt}`);

if (run?.id !== id || run?.run_attempt !== attempt ||
    latestRun?.id !== id || latestRun?.workflow_id !== run?.workflow_id ||
    latestRun?.head_sha !== run?.head_sha) {
  throw new Error('Exact workflow-run attempt identity could not be proven.');
}
if (requestedHeadSha && run.head_sha?.toLowerCase() !== requestedHeadSha) {
  throw new Error(`Requested head ${requestedHeadSha} does not match run head ${run.head_sha}.`);
}

const currentHeadSha = await currentHeadForRun(repo, run);
const currentBlocker = latestRun.run_attempt === attempt &&
  currentHeadSha === run.head_sha &&
  run.status === 'completed';

async function collectRunJobs(repo, id, attempt, request) {
  const jobs = [];
  const seen = new Set();
  let expected = null;
  const incomplete = () => ({ jobs, jobListComplete: false });
  for (let page = 1; page <= 1000; page++) {
    let response;
    try {
      response = await request(`/repos/${repo}/actions/runs/${id}/attempts/${attempt}/jobs?per_page=100&page=${page}`);
    } catch {
      return incomplete();
    }
    if (!Array.isArray(response?.jobs) || !Number.isSafeInteger(response.total_count) || response.total_count < 0) return incomplete();
    if (expected === null) expected = response.total_count;
    if (response.total_count !== expected || response.jobs.length > 100) return incomplete();
    for (const job of response.jobs) {
      if (!Number.isSafeInteger(job?.id) || seen.has(job.id)) return incomplete();
      if (job.run_id !== id || job.head_sha !== run.head_sha ||
          (Object.hasOwn(job, 'run_attempt') && job.run_attempt !== attempt)) return incomplete();
      seen.add(job.id);
      jobs.push(job);
    }
    if (jobs.length === expected) return { jobs, jobListComplete: true };
    if (jobs.length > expected || response.jobs.length < 100) return incomplete();
  }
  return incomplete();
}

const { jobs, jobListComplete } = await collectRunJobs(repo, id, attempt, githubJson);
const { observations, unavailableJobLogs } = await collectObservations(repo, run, jobs);
const logScanComplete = jobListComplete && unavailableJobLogs.length === 0;

if (shouldIngest && currentBlocker) {
  for (const observation of observations) await ingestObservation(observation);
}

writeSkipReport(observations, {
  root,
  filename: 'github-test-skips-latest.json',
  source: 'github_actions',
  extra: {
    repository: repo,
    requested_run_id: id,
    requested_run_attempt: attempt,
    latest_run_attempt: latestRun.run_attempt,
    head_sha: run.head_sha,
    current_head_sha: currentHeadSha,
    current_blocker: currentBlocker,
    superseded_attempt: latestRun.run_attempt > attempt,
    workflow_name: run.name,
    workflow_conclusion: run.conclusion,
    workflow_skip_count: observations.filter((item) => item.classification === 'workflow_skipped').length,
    job_skip_count: observations.filter((item) => item.classification === 'job_skipped').length,
    job_cancelled_count: observations.filter((item) => item.classification === 'job_cancelled').length,
    step_skip_count: observations.filter((item) => item.classification === 'step_skipped').length,
    marker_skip_count: observations.filter((item) => !['workflow_skipped', 'job_skipped', 'job_cancelled', 'step_skipped'].includes(item.classification)).length,
    job_list_complete: jobListComplete,
    log_scan_complete: logScanComplete,
    unavailable_job_logs: unavailableJobLogs,
    ingested: shouldIngest && currentBlocker,
  },
});

console.log('CONTROL_ROOM_GITHUB_TEST_SKIP_REPORT_WRITTEN');
if (!logScanComplete) {
  console.error('CONTROL_ROOM_GITHUB_TEST_SKIP_REPORT_INCOMPLETE');
  process.exitCode = 1;
}
