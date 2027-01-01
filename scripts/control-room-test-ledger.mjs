import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {PRODUCTION_PROJECT_REF} from './verify-supabase-history-reconciliation-plan.mjs';

export const CONTROL_ROOM_TEST_LEDGER_SCHEMA_VERSION = 1;

const FAILURE_CONCLUSIONS = new Set([
  'action_required',
  'cancelled',
  'failure',
  'startup_failure',
  'stale',
  'timed_out',
]);

const RETRYABLE_GITHUB_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const DEFAULT_GITHUB_RETRY_ATTEMPTS = 4;
const DEFAULT_GITHUB_RETRY_DELAY_MS = 250;
const DEFAULT_GITHUB_RETRY_MAX_DELAY_MS = 60_000;

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeSha(value) {
  return clean(value).toLowerCase();
}

function timestamp(value) {
  const time = Date.parse(value ?? '');
  return Number.isFinite(time) ? time : 0;
}

function checkKey(run) {
  const app = clean(run?.app?.slug) || clean(run?.app?.name) || 'unknown-app';
  return `${app}\u0000${clean(run?.name)}`;
}

export function githubActionsJobId(detailsUrl) {
  const value = clean(detailsUrl);
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.hostname !== 'github.com') return null;
    const match = url.pathname.match(/^\/[^/]+\/[^/]+\/actions\/runs\/\d+\/job\/(\d+)\/?$/u);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

function supabaseProjectRef(detailsUrl) {
  const value = clean(detailsUrl);
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.origin !== 'https://supabase.com' || url.username || url.password) return null;
    const match = url.pathname.match(/^\/dashboard\/project\/([a-z0-9]+)(?:\/|$)/i);
    return match?.[1]?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

export function classifyProviderAuthority(run) {
  const app = clean(run?.app?.slug) || clean(run?.app?.name) || 'unknown-app';
  if (app !== 'supabase') {
    return {
      providerAuthority: 'not-applicable',
      providerTarget: null,
      expectedProviderTarget: null,
      authorityDisposition: null,
      blockReason: null,
    };
  }

  const directProjectRef = supabaseProjectRef(run?.details_url);
  let marketplaceProjectRef = null;
  let marketplaceBindingVerified = false;
  try {
    const url = new URL(clean(run?.details_url));
    const products = url.searchParams.getAll('product_id');
    const resources = url.searchParams.getAll('resource_id');
    if (url.origin === 'https://vercel.com' && !url.username && !url.password &&
        url.pathname === '/api/marketplace/sso' && products.length === 1 &&
        products[0] === 'supabase' && resources.length === 1 &&
        /^[a-z0-9]{20}$/.test(resources[0])) {
      marketplaceProjectRef = resources[0];
      // Provider readback (2026-12-20): the canonical project's organization_id
      // is vercel_icfg_v3CousBaJVAqOT9wXYPLhyR2. Bind the exact Supabase GitHub
      // App and marketplace installation, not merely the claimed project ref.
      // This is source-bound identity evidence only, not fresh runtime proof.
      const integrations = url.searchParams.getAll('integrationConfigurationId');
      marketplaceBindingVerified = run?.app?.id === 330661 &&
        run?.app?.slug === 'supabase' &&
        integrations.length === 1 &&
        integrations[0] === 'icfg_v3CousBaJVAqOT9wXYPLhyR2';
    }
  } catch {
    // Invalid or absent URLs provide no target evidence.
    marketplaceProjectRef = null;
  }
  const observedProjectRef = directProjectRef || marketplaceProjectRef;
  if (!observedProjectRef) {
    return {
      providerAuthority: 'unknown-target',
      providerTarget: null,
      expectedProviderTarget: PRODUCTION_PROJECT_REF,
      authorityDisposition: 'blocked',
      blockReason: 'supabase_project_unresolved',
    };
  }

  if (observedProjectRef !== PRODUCTION_PROJECT_REF) {
    return {
      providerAuthority: 'foreign-target',
      providerTarget: observedProjectRef,
      expectedProviderTarget: PRODUCTION_PROJECT_REF,
      authorityDisposition: 'blocked',
      blockReason: 'supabase_project_mismatch',
    };
  }

  if (!directProjectRef && !marketplaceBindingVerified) {
    return {
      providerAuthority: 'unknown-target',
      providerTarget: observedProjectRef,
      expectedProviderTarget: PRODUCTION_PROJECT_REF,
      authorityDisposition: 'blocked',
      blockReason: 'supabase_marketplace_authority_unverified',
    };
  }

  return {
    providerAuthority: 'canonical-target',
    providerTarget: observedProjectRef,
    expectedProviderTarget: PRODUCTION_PROJECT_REF,
    authorityDisposition: null,
    blockReason: null,
  };
}

export function mapCheckState(run) {
  const status = clean(run?.status);
  const conclusion = clean(run?.conclusion);
  if (['queued', 'requested', 'waiting'].includes(status)) return 'queued';
  if (['in_progress', 'pending'].includes(status)) return 'running';
  if (status !== 'completed') return 'unknown';
  if (conclusion === 'success') return 'passed';
  if (conclusion === 'neutral' || conclusion === 'skipped') return 'skipped';
  if (FAILURE_CONCLUSIONS.has(conclusion)) return 'failed';
  return 'unknown';
}

export function manifestExcludedCheckNames(manifest) {
  const excluded = Array.isArray(manifest?.source?.excludedChecks)
    ? manifest.source.excludedChecks
    : [];
  const names = new Set();
  for (const entry of excluded) {
    const checkName = clean(entry?.checkName);
    if (checkName) names.add(checkName);
    // Startup-failure records are named
    // `Workflow startup: <workflow name> (<event>, workflow <id>)`; the id is
    // not stable contract, so manifest exclusions may name the workflow and
    // match that record prefix. Real check runs from the workflow keep their
    // own job names and are never excluded by this entry.
    const workflowStartupName = clean(entry?.workflowStartupName);
    if (workflowStartupName) names.add(`Workflow startup: ${workflowStartupName} (`);
  }
  return names;
}

function loadManifestExcludedChecks() {
  try {
    const manifestPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../.control-room/test-ledger.manifest.json',
    );
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return manifestExcludedCheckNames(manifest);
  } catch {
    return new Set();
  }
}

export function selectLatestChecks(checkRuns, expectedSha, observerCheckName = '', excludedCheckNames = new Set()) {
  const exactSha = normalizeSha(expectedSha);
  const selected = new Map();

  for (const run of Array.isArray(checkRuns) ? checkRuns : []) {
    if (!run || normalizeSha(run.head_sha) !== exactSha) continue;
    if (observerCheckName && clean(run.name) === observerCheckName) continue;
    if (excludedCheckNames.size > 0 && [...excludedCheckNames].some((excluded) =>
      clean(run.name) === excluded ||
      (excluded.startsWith('Workflow startup: ') && clean(run.name).startsWith(excluded)))) continue;
    if (!clean(run.name)) continue;

    const key = checkKey(run);
    const current = selected.get(key);
    // Check-run IDs are allocated at creation; completion timestamps can make an
    // older completed attempt look newer than a just-queued replacement.
    const currentId = /^\d+$/.test(String(current?.id ?? '')) ? BigInt(current.id) : null;
    const candidateId = /^\d+$/.test(String(run.id ?? '')) ? BigInt(run.id) : null;
    const currentTime = timestamp(current?.started_at ?? current?.completed_at);
    const candidateTime = timestamp(run.started_at ?? run.completed_at);
    const newer = currentId !== null && candidateId !== null
      ? candidateId > currentId || (candidateId === currentId && candidateTime >= currentTime)
      : candidateTime >= currentTime;
    if (!current || newer) selected.set(key, run);
  }

  return [...selected.values()]
    .map((run) => ({
      id: String(run.id ?? ''),
      name: clean(run.name),
      app: clean(run?.app?.slug) || clean(run?.app?.name) || 'unknown-app',
      state: mapCheckState(run),
      status: clean(run.status) || 'unknown',
      conclusion: clean(run.conclusion) || null,
      headSha: normalizeSha(run.head_sha),
      startedAt: clean(run.started_at) || null,
      completedAt: clean(run.completed_at) || null,
      detailsUrl: clean(run.details_url) || clean(run.html_url) || null,
      externalId: clean(run.external_id) || null,
      ...classifyProviderAuthority(run),
    }))
    .sort((left, right) => left.name.localeCompare(right.name) || left.app.localeCompare(right.app));
}

export function aggregateTestLedger(checks) {
  const list = Array.isArray(checks) ? checks : [];
  const counts = {
    total: list.length,
    passed: list.filter((check) => check.state === 'passed').length,
    failed: list.filter((check) => check.state === 'failed').length,
    queued: list.filter((check) => check.state === 'queued').length,
    running: list.filter((check) => check.state === 'running').length,
    skipped: list.filter((check) => check.state === 'skipped').length,
    unknown: list.filter((check) => check.state === 'unknown').length,
  };

  let state = 'passed';
  if (counts.total === 0) state = 'unknown';
  else if (counts.failed > 0) state = 'failed';
  else if (counts.queued > 0 || counts.running > 0) state = 'pending';
  else if (counts.skipped > 0 || counts.unknown > 0) state = 'warning';

  return {state, counts};
}

export function classifyObservation({checks, oldEnough, fingerprint, previousFingerprint}) {
  const list = Array.isArray(checks) ? checks : [];
  const repeated = Boolean(oldEnough) && fingerprint !== '' && fingerprint === previousFingerprint;
  if (!repeated) return 'observing';

  if (list.some((check) => check.state === 'failed')) return 'decisive-failure';
  if (!list.some((check) => check.state === 'queued' || check.state === 'running')) return 'stable';
  return 'observing';
}

export function buildTestLedger({runtimeState = null,
  repository,
  sha,
  branch,
  runId,
  checks,
  observerState = 'observing',
  snapshotComplete = true,
  observedAt = new Date(),
}) {
  const aggregate = aggregateTestLedger(checks);
  return {
    schemaVersion: CONTROL_ROOM_TEST_LEDGER_SCHEMA_VERSION,
    repository,
    commitSha: normalizeSha(sha),
    branch: clean(branch) || null,
    generatedAt: observedAt.toISOString(),
    ...(runtimeState ? { runtimeState } : {}),
    source: {
      provider: 'github-check-runs',
      exactRef: 'commit-sha',
      dedupe: 'latest-by-app-and-name',
      includesAllDiscoveredChecks: snapshotComplete === true,
      excludesObserverCheck: true,
    },
    runner: {
      provider: 'github-actions',
      runId: clean(runId) || null,
      observerState,
      authoritativeForMerge: false,
    },
    aggregate,
    checks,
  };
}

export function assertLedgerMergeReady(ledger, outputPath = 'artifacts/control-room-test-ledger.json') {
  if (ledger?.source?.includesAllDiscoveredChecks !== true) {
    throw new Error(`Exact-head check snapshot is incomplete. Evidence: ${outputPath}`);
  }
  const counts = ledger?.aggregate?.counts;
  if (!counts || counts.total === 0) {
    throw new Error(`No exact-head checks were discovered. Evidence: ${outputPath}`);
  }

  const foreignSupabase = Array.isArray(ledger?.checks)
    ? ledger.checks.find((check) => check.providerAuthority === 'foreign-target' && check.app === 'supabase')
    : null;
  if (foreignSupabase) {
    throw new Error(
      `Exact-head Supabase check is bound to a foreign project. Expected ${foreignSupabase.expectedProviderTarget}, observed ${foreignSupabase.providerTarget}. BLOCKED: external integration misbound. Evidence: ${outputPath}`,
    );
  }

  // A successful provider check cannot prove the intended project when its target is unresolved.
  const unresolvedSupabase = Array.isArray(ledger?.checks)
    ? ledger.checks.find((check) => check.app === 'supabase' && check.providerAuthority === 'unknown-target')
    : null;
  if (unresolvedSupabase) {
    throw new Error(`Exact-head Supabase check target is unresolved. BLOCKED: provider identity unverified. Evidence: ${outputPath}`);
  }

  if (counts.failed > 0) {
    throw new Error(`Exact-head check failures remain. Evidence: ${outputPath}`);
  }

  if (ledger?.runner?.observerState !== 'stable') {
    throw new Error(
      `Exact-head checks did not reach a stable terminal state before the observation window expired. Evidence: ${outputPath}`,
    );
  }

  if (counts.queued > 0 || counts.running > 0) {
    throw new Error(`Exact-head checks are still pending. Evidence: ${outputPath}`);
  }

  if (counts.unknown > 0) {
    throw new Error(`Exact-head checks contain unknown terminal states. Evidence: ${outputPath}`);
  }

  return ledger;
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function header(response, name) {
  return clean(response?.headers?.get?.(name));
}

export function isRetryableGithubStatus(status) {
  return RETRYABLE_GITHUB_STATUSES.has(Number(status));
}

export function isRetryableGithubResponse(response) {
  const status = Number(response?.status);
  if (isRetryableGithubStatus(status)) return true;
  if (status !== 403) return false;

  // GitHub may use 403 for primary or secondary rate limits. Do not retry a
  // generic authorization 403; require provider rate-limit evidence.
  return header(response, 'retry-after') !== ''
    || header(response, 'x-ratelimit-remaining') === '0';
}

function githubRetryDelayMs(response, attempt, baseDelayMs, maxDelayMs) {
  const exponentialDelay = baseDelayMs * (2 ** (attempt - 1));
  const retryAfterSeconds = Number(header(response, 'retry-after'));
  const rateLimitResetSeconds = Number(header(response, 'x-ratelimit-reset'));
  const nowSeconds = Date.now() / 1000;

  const retryAfterDelay = Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0
    ? retryAfterSeconds * 1000
    : 0;
  const resetDelay = Number.isFinite(rateLimitResetSeconds) && rateLimitResetSeconds > nowSeconds
    ? Math.ceil((rateLimitResetSeconds - nowSeconds) * 1000)
    : 0;

  return Math.min(
    maxDelayMs,
    Math.max(exponentialDelay, retryAfterDelay, resetDelay),
  );
}

export async function githubJson(url, token, options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepImpl = options.sleepImpl ?? sleep;
  const maxAttempts = Number.isInteger(options.maxAttempts) && options.maxAttempts > 0
    ? options.maxAttempts
    : DEFAULT_GITHUB_RETRY_ATTEMPTS;
  const baseDelayMs = Number.isFinite(options.baseDelayMs) && options.baseDelayMs >= 0
    ? options.baseDelayMs
    : DEFAULT_GITHUB_RETRY_DELAY_MS;
  const maxDelayMs = Number.isFinite(options.maxDelayMs) && options.maxDelayMs >= 0
    ? options.maxDelayMs
    : DEFAULT_GITHUB_RETRY_MAX_DELAY_MS;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let response;
    let errorBody = '';

    try {
      response = await fetchImpl(url, {
        signal: AbortSignal.timeout(15_000),
        redirect: 'error',
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'User-Agent': 'control-room-test-ledger',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });

      if (response.ok) {
        return await response.json();
      }

      errorBody = await response.text();
    } catch (error) {
      if (attempt >= maxAttempts) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`GitHub check lookup transport/body failed after ${attempt} attempts: ${message}`);
      }
      await sleepImpl(Math.min(maxDelayMs, baseDelayMs * (2 ** (attempt - 1))));
      continue;
    }

    if (!isRetryableGithubResponse(response) || attempt >= maxAttempts) {
      throw new Error(
        `GitHub check lookup failed (${response.status}) after ${attempt} attempt(s): ${errorBody.slice(0, 500)}`,
      );
    }

    await sleepImpl(githubRetryDelayMs(response, attempt, baseDelayMs, maxDelayMs));
  }

  throw new Error('GitHub check lookup exhausted retries without a response.');
}

export async function reconcileGithubActionsCheckRuns(checkRuns, {repository, token, fetchJob = null} = {}) {
  const [owner, repo] = clean(repository).split('/');
  if (!owner || !repo || !token) return Array.isArray(checkRuns) ? checkRuns : [];

  const lookup = fetchJob ?? (async (jobId) => {
    const url = new URL(`https://api.github.com/repos/${owner}/${repo}/actions/jobs/${jobId}`);
    return githubJson(url, token);
  });

  return Promise.all((Array.isArray(checkRuns) ? checkRuns : []).map(async (run) => {
    const app = clean(run?.app?.slug) || clean(run?.app?.name);
    const status = clean(run?.status);
    if (app !== 'github-actions' || !['queued', 'requested', 'waiting', 'in_progress', 'pending'].includes(status)) {
      return run;
    }

    const jobId = githubActionsJobId(run?.details_url || run?.html_url);
    if (!jobId) return run;

    try {
      const job = await lookup(jobId);
      if (clean(job?.status) !== 'completed') return run;
      // A completed Actions job is corroboration only for its own check and commit.
      const head = normalizeSha(run?.head_sha);
      const checkId = String(run?.id ?? '');
      const expectedCheck = `https://api.github.com/repos/${owner}/${repo}/check-runs/${checkId}`;
      if (!head || !/^\d+$/u.test(checkId) || String(job?.id ?? '') !== jobId ||
          normalizeSha(job?.head_sha) !== head ||
          clean(job?.check_run_url).toLowerCase() !== expectedCheck.toLowerCase()) return run;
      const conclusion = clean(job?.conclusion);
      if (!conclusion) return run;
      // A successful conclusion without executed steps is not corroboration.
      if (conclusion === 'success' && (!Array.isArray(job?.steps) ||
          !job.steps.some((step) => clean(step?.status) === 'completed' &&
            clean(step?.conclusion) === 'success'))) return run;
      return {
        ...run,
        status: 'completed',
        conclusion,
        completed_at: clean(job?.completed_at) || run?.completed_at || null,
        _reconciledFromActionsJob: true,
      };
    } catch {
      console.warn('CONTROL_ROOM_LEDGER_RECONCILIATION_UNAVAILABLE');
      return run;
    }
  }));
}

// GitHub check runs can arrive while pages are being read. Re-enumerate the
// complete set when an offset-based page boundary moves; never dedupe away
// missing runs or treat an incomplete snapshot as a passing observation.
const CHECK_SNAPSHOT_RETRY_DELAYS_MS = [250, 500];

export class CheckSnapshotUnstableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CheckSnapshotUnstableError';
  }
}

export async function fetchAllCheckRuns({
  repository, sha, token, getJson = githubJson, sleepImpl = sleep,
}) {
  const [owner, repo] = clean(repository).split('/');
  if (!owner || !repo) throw new Error('GITHUB_REPOSITORY must use owner/repo format.');

  let lastError;
  for (let attempt = 0; attempt <= CHECK_SNAPSHOT_RETRY_DELAYS_MS.length; attempt += 1) {
    const runs = [];
    let providerTotal = null;
    let countMoved = false;
    for (let page = 1; page <= 10; page += 1) {
      const url = new URL(`https://api.github.com/repos/${owner}/${repo}/commits/${sha}/check-runs`);
      url.searchParams.set('filter', 'all');
      url.searchParams.set('per_page', '100');
      url.searchParams.set('page', String(page));
      const payload = await getJson(url, token);
      if (!Array.isArray(payload?.check_runs) || !Number.isSafeInteger(payload.total_count) || payload.total_count < 0) {
        throw new Error('GitHub check-run page has an invalid or incomplete shape.');
      }
      const pageRuns = payload.check_runs;
      if (providerTotal === null) providerTotal = payload.total_count;
      else if (payload.total_count !== providerTotal) countMoved = true;
      runs.push(...pageRuns);
      if (page === 10 && pageRuns.length === 100) {
        throw new Error('GitHub check-run enumeration reached the 1000-record limit; refusing partial ledger.');
      }
      if (pageRuns.length < 100) break;
    }
    const ids = runs.map((run) => String(run?.id ?? ''));
    const invalidIds = ids.some((id) => !/^\d+$/.test(id)) || new Set(ids).size !== runs.length;
    const mismatchedHead = runs.some((run) => normalizeSha(run?.head_sha) !== normalizeSha(sha));
    if (!invalidIds && !mismatchedHead && !countMoved && providerTotal === runs.length) return runs;

    lastError = mismatchedHead
      ? new CheckSnapshotUnstableError('GitHub check-run snapshot returned missing or mismatched head SHA; refusing partial ledger.')
      : invalidIds
      ? new CheckSnapshotUnstableError('GitHub check-run pagination returned missing or duplicate IDs; refusing partial ledger.')
      : new CheckSnapshotUnstableError(`GitHub check-run enumeration incomplete: fetched ${runs.length} of ${providerTotal}; refusing partial ledger.`);
    if (attempt < CHECK_SNAPSHOT_RETRY_DELAYS_MS.length) {
      await sleepImpl(CHECK_SNAPSHOT_RETRY_DELAYS_MS[attempt]);
    }
  }
  throw lastError;
}


function writeLedger(outputPath, ledger) {
  fs.mkdirSync(path.dirname(outputPath), {recursive: true});
  fs.writeFileSync(outputPath, `${JSON.stringify(ledger, null, 2)}\n`, 'utf8');
}

// Workflow startup failures may have no job or check-run record. Preserve the
// failed startup by workflow identity and event until that same lane succeeds.
function compareWorkflowAttempts(left, right) {
  const leftId = BigInt(left.id);
  const rightId = BigInt(right.id);
  if (leftId === rightId) {
    const attempt = (left.run_attempt ?? 1) - (right.run_attempt ?? 1);
    if (attempt) return attempt;
  }
  const leftTime = timestamp(left.run_started_at ?? left.created_at);
  const rightTime = timestamp(right.run_started_at ?? right.created_at);
  if (leftTime && rightTime && leftTime !== rightTime) return leftTime - rightTime;
  return leftId > rightId ? 1 : leftId < rightId ? -1 : 0;
}

function compareWorkflowCompletion(left, right) {
  const leftTime = timestamp(left.updated_at ?? left.completed_at);
  const rightTime = timestamp(right.updated_at ?? right.completed_at);
  if (leftTime && rightTime && leftTime !== rightTime) return leftTime - rightTime;
  return compareWorkflowAttempts(left, right);
}

// Founder ruling 2026-12-15: a startup_failure is also superseded when the
// same workflow, branch and exact head succeeds under the twin pull-request
// event (pull_request <-> pull_request_target). A real failure conclusion in
// any lane of that workflow+branch blocks supersession; workflows with no
// twin event (e.g. Merge Membrane, pull_request_target only) stay preserved.
export function workflowStartupFailureChecks(runs, sha, repository) {
  const latest = new Map();
  const latestStartupFailure = new Map();
  const latestSuccess = new Map();
  const twinEvent = {pull_request: 'pull_request_target', pull_request_target: 'pull_request'};
  const realFailureLanes = new Set();
  for (const run of runs) {
    if (run?.head_sha !== sha) continue;
    const workflowPath = String(run.path ?? '').split('@')[0];
    if (workflowPath === '.github/workflows/control-room-test-ledger.yml' ||
        workflowPath === '.github/workflows/control-room-test-ledger-ci.yml') continue;
    if (!/^\d+$/.test(String(run.id ?? '')) || !/^\d+$/.test(String(run.workflow_id ?? '')) ||
        !run.event || !run.name || !run.head_branch) {
      throw new Error('Invalid exact-head workflow-run identity.');
    }
    const key = JSON.stringify([String(run.workflow_id), run.event, run.head_branch]);
    const old = latest.get(key);
    if (!old || compareWorkflowAttempts(run, old) > 0) latest.set(key, run);
    const success = latestSuccess.get(key);
    if (run.status === 'completed' && run.conclusion === 'success' &&
        (!success || compareWorkflowAttempts(run, success) > 0)) latestSuccess.set(key, run);
    if (run.status === 'completed' && run.conclusion === 'failure') {
      realFailureLanes.add(JSON.stringify([String(run.workflow_id), run.head_branch]));
    }
    const oldFailure = latestStartupFailure.get(key);
    if (run.status === 'completed' && run.conclusion === 'startup_failure' &&
        (!oldFailure || compareWorkflowAttempts(run, oldFailure) > 0)) {
      latestStartupFailure.set(key, run);
    }
  }
  return [...latest].flatMap(([key, newest]) => {
    if (newest.status === 'completed' && newest.conclusion === 'success') return [];
    // GitHub may return only the newer state of the same run ID on a rerun.
    // A rerun pending before its first job must not vanish from the ledger.
    const lastFailure = latestStartupFailure.get(key);
    const recovery = latestSuccess.get(key);
    const unresolved = lastFailure && (!recovery || compareWorkflowAttempts(lastFailure, recovery) >= 0)
      ? lastFailure : null;
    const pendingRetry = ['queued', 'running'].includes(mapCheckState(newest)) &&
      (lastFailure || (Number.isSafeInteger(newest.run_attempt) && newest.run_attempt > 1));
    const run = unresolved ?? (pendingRetry ? newest : null);
    if (!run) return [];
    if (run.conclusion === 'startup_failure' && twinEvent[run.event] &&
        !realFailureLanes.has(JSON.stringify([String(run.workflow_id), run.head_branch]))) {
      const twin = latest.get(JSON.stringify(
        [String(run.workflow_id), twinEvent[run.event], run.head_branch]));
      if (twin?.status === 'completed' && twin.conclusion === 'success' &&
          compareWorkflowCompletion(twin, run) > 0) return [];
    }
    return [{
      id: String(run.id),
      name: `Workflow startup: ${run.name} (${run.event}, workflow ${run.workflow_id}, branch ${JSON.stringify(run.head_branch)})`,
      app: {slug: 'github-actions-workflow'},
      head_sha: sha,
      status: run.status,
      conclusion: run.conclusion ?? null,
      started_at: run.created_at,
      completed_at: run.updated_at,
      details_url: `https://github.com/${repository}/actions/runs/${run.id}`,
    }];
  });
}

export async function fetchExactHeadEvidence({repository, sha, token, getJson = githubJson, sleepImpl = sleep}) {
  const [owner, repo] = repository.split('/');
  const [checks, workflows] = await Promise.all([
    fetchAllCheckRuns({repository, sha, token, getJson, sleepImpl}),
    (async () => {
      const runs = [];
      let total = null;
      for (let page = 1; page <= 10; page += 1) {
        const url = new URL(`https://api.github.com/repos/${owner}/${repo}/actions/runs`);
        url.searchParams.set('head_sha', sha);
        url.searchParams.set('per_page', '100');
        url.searchParams.set('page', String(page));
        const payload = await getJson(url, token);
        if (!Array.isArray(payload?.workflow_runs) || !Number.isSafeInteger(payload.total_count) ||
            payload.total_count < 0 || (total !== null && total !== payload.total_count)) {
          throw new CheckSnapshotUnstableError('Incomplete or moving exact-head workflow-run snapshot.');
        }
        total = payload.total_count;
        runs.push(...payload.workflow_runs);
        if (payload.workflow_runs.length < 100) break;
      }
      const ids = runs.map(run => String(run?.id ?? ''));
      if (runs.length !== total || ids.some(id => !/^\d+$/.test(id)) ||
          new Set(ids).size !== ids.length || runs.some(run => run.head_sha !== sha)) {
        throw new CheckSnapshotUnstableError('Incomplete, duplicate or mismatched exact-head workflow-run snapshot.');
      }
      return runs;
    })(),
  ]);
  return [...checks, ...workflowStartupFailureChecks(workflows, sha, repository)];
}

export async function observeExactHeadChecks(env = process.env, {
  now = Date.now, sleepImpl = sleep, fetchRuns = fetchExactHeadEvidence,
  reconcileRuns = reconcileGithubActionsCheckRuns, writeLedgerImpl = writeLedger,
} = {}) {
  const repository = clean(env.GITHUB_REPOSITORY);
  const sha = normalizeSha(env.EXPECTED_HEAD_SHA || env.GITHUB_SHA);
  const branch = clean(env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME);
  const token = clean(env.GITHUB_TOKEN);
  const runId = clean(env.GITHUB_RUN_ID);
  const observerCheckName = clean(env.CONTROL_ROOM_LEDGER_SELF_CHECK || 'Publish exact-head test ledger');
  const outputPath = clean(env.CONTROL_ROOM_TEST_LEDGER_PATH) || 'artifacts/control-room-test-ledger.json';
  const runtimeStatePath = clean(env.CONTROL_ROOM_RUNTIME_STATE_PATH);
  const runtimeState = runtimeStatePath
    ? JSON.parse(fs.readFileSync(runtimeStatePath, 'utf8'))
    : null;
  if (runtimeState) {
    if (clean(runtimeState.repository) !== repository) throw new Error('Runtime-state receipt repository does not match the ledger repository.');
    if (normalizeSha(runtimeState.sourceSha) !== sha) throw new Error('Runtime-state receipt sourceSha does not match the exact ledger head.');
    if (!/^sha256:[0-9a-f]{64}$/u.test(clean(runtimeState?.trackedConfig?.sha256))) throw new Error('Runtime-state receipt is missing a valid tracked-config fingerprint.');
  }
  const timeoutMs = Number(env.CONTROL_ROOM_LEDGER_TIMEOUT_MS || 20 * 60 * 1000);
  const pollMs = Number(env.CONTROL_ROOM_LEDGER_POLL_MS || 10_000);
  const minimumObservationMs = Number(env.CONTROL_ROOM_LEDGER_MINIMUM_MS || 30_000);

  if (!repository || !sha || !token) {
    throw new Error('GITHUB_REPOSITORY, EXPECTED_HEAD_SHA/GITHUB_SHA, and GITHUB_TOKEN are required.');
  }

  const startedAt = now();
  let previousFingerprint = '';
  let checks = [];
  let observerState = 'observing';
  let snapshotComplete = false;
  const excludedCheckNames = loadManifestExcludedChecks();

  while (now() - startedAt < timeoutMs) {
    try {
      const runs = await fetchRuns({repository, sha, token});
      // Fetch and reconciliation are one observation. Neither can independently
      // authorize the previously written snapshot as the current one.
      const reconciledRuns = await reconcileRuns(runs, {repository, token});
      if (!Array.isArray(reconciledRuns)) throw new Error('CONTROL_ROOM_RECONCILIATION_INVALID');
      checks = selectLatestChecks(reconciledRuns, sha, observerCheckName, excludedCheckNames);
    } catch (error) {
      // Invalidate earlier evidence before retrying or propagating a provider failure.
      snapshotComplete = false;
      checks = [];
      previousFingerprint = '';
      observerState = 'observing';
      writeLedgerImpl(outputPath, buildTestLedger({runtimeState, repository, sha, branch, runId, checks,
        observerState, snapshotComplete: false, observedAt: new Date(now())}));
      if (!(error instanceof CheckSnapshotUnstableError)) throw error;
      console.warn('CONTROL_ROOM_CHECK_SNAPSHOT_UNSTABLE');
      await sleepImpl(pollMs);
      continue;
    }
    snapshotComplete = true;
    writeLedgerImpl(outputPath, buildTestLedger({runtimeState, repository, sha, branch, runId, checks, observedAt: new Date(now())}));

    const fingerprint = JSON.stringify(checks.map((check) => [
      check.app,
      check.name,
      check.id,
      check.state,
      check.providerAuthority,
      check.providerTarget,
    ]));
    const oldEnough = now() - startedAt >= minimumObservationMs;
    observerState = classifyObservation({checks, oldEnough, fingerprint, previousFingerprint});
    previousFingerprint = fingerprint;

    if (observerState !== 'observing') break;
    await sleepImpl(pollMs);
  }

  const ledger = buildTestLedger({runtimeState,
    repository,
    sha,
    branch,
    runId,
    checks,
    observerState: observerState === 'observing' ? 'window-expired' : observerState,
    snapshotComplete,
    observedAt: new Date(now()),
  });
  writeLedgerImpl(outputPath, ledger);
  if (!snapshotComplete) throw new Error(`No complete current exact-head snapshot. Evidence: ${outputPath}`);
  assertLedgerMergeReady(ledger, outputPath);

  console.log(JSON.stringify(ledger, null, 2));
  return ledger;
}

const isDirectExecution = process.argv[1]
  && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectExecution) {
  observeExactHeadChecks().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    process.exit(1);
  });
}
