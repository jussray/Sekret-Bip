const REPOSITORY = 'jussray/Sekret-Bip';
const KNOWN_OUTCOMES = new Set(['success','failure','cancelled','timed_out','action_required','stale','startup_failure','skipped','neutral']);
const INTERRUPTED = new Set(['cancelled','timed_out','action_required','stale','startup_failure']);
const CONDITIONAL = new Set(['skipped','neutral']);
const SECURITY = /gitguardian|secret.scan|codeql|vulnerabilit|security|branch.protection|authority|ruleset|defender|devskim|bearer/i;
const PAYMENT = /stripe|billing|checkout|payment|entitlement|jusspay/i;
const positive = value => Number.isSafeInteger(value) && value > 0;
const validSha = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const receipt = (disposition, recommendedOwner, counts = {}) => ({
  disposition,
  recommendedOwner,
  counts,
  mutationAuthorized: false,
  retryAuthorized: false,
  mergeAuthorized: false,
  deployAuthorized: false,
});

function runIdentityValid(run) {
  return run?.head_repository?.full_name === REPOSITORY &&
    run.status === 'completed' &&
    validSha(run.head_sha) &&
    positive(run.id) &&
    positive(run.workflow_id) &&
    positive(run.run_attempt) &&
    KNOWN_OUTCOMES.has(run.conclusion);
}

function jobsEvidenceValid(run, jobsPage) {
  const jobs = jobsPage?.jobs;
  if (!Array.isArray(jobs) || !Number.isSafeInteger(jobsPage.total_count) || jobsPage.total_count !== jobs.length || jobs.length >= 100) return false;
  if (new Set(jobs.map(job => job?.id)).size !== jobs.length) return false;
  return jobs.every(job => positive(job?.id) &&
    job.run_id === run.id &&
    job.head_sha === run.head_sha &&
    (!Object.hasOwn(job, 'run_attempt') || job.run_attempt === run.run_attempt) &&
    job.status === 'completed' &&
    KNOWN_OUTCOMES.has(job.conclusion) &&
    typeof job.name === 'string' &&
    Array.isArray(job.steps) &&
    new Set(job.steps.map(step => step?.number)).size === job.steps.length &&
    job.steps.every(step => positive(step?.number) && typeof step.name === 'string' && KNOWN_OUTCOMES.has(step.conclusion)));
}

export function classifyCompletedAttempt(run, jobsPage) {
  if (!runIdentityValid(run)) return receipt('unsupported-subject', 'Founder Control Room');
  if (!jobsEvidenceValid(run, jobsPage)) return receipt('evidence-missing', 'SOL');
  const jobs = jobsPage.jobs;
  if (jobs.length === 0) return receipt('workflow-no-jobs', 'Founder Control Room');

  const counts = {};
  for (const job of jobs) counts[job.conclusion] = (counts[job.conclusion] || 0) + 1;
  const failed = jobs.filter(job => job.conclusion === 'failure');
  const failedNames = failed.flatMap(job => [
    job.name,
    ...job.steps.filter(step => step.conclusion === 'failure').map(step => step.name),
  ]);

  if (failedNames.some(name => SECURITY.test(name))) {
    return receipt('security-or-authority-review', 'Founder Control Room / Protect Me Model Two', counts);
  }
  if (failedNames.some(name => PAYMENT.test(name))) {
    return receipt('payment-review', 'Founder Control Room / JussPay', counts);
  }
  if (failed.some(job => job.steps.some(step => step.conclusion === 'failure'))) {
    return receipt('executed-failure-review', 'Chief / PromptOS', counts);
  }
  if (jobs.some(job => INTERRUPTED.has(job.conclusion)) || INTERRUPTED.has(run.conclusion)) {
    return receipt('interrupted-review', 'Founder Control Room', counts);
  }
  if (jobs.some(job => CONDITIONAL.has(job.conclusion)) || CONDITIONAL.has(run.conclusion)) {
    return receipt('conditional-job-review', 'Founder Control Room / SOL', counts);
  }
  if (failed.length && failed.every(job => job.steps.length === 0)) {
    return receipt('zero-step-failure-review', 'Founder Control Room', counts);
  }
  return receipt('evidence-missing', 'SOL', counts);
}

export function validateExactAttemptEvidence({
  requestedRunId,
  requestedAttempt,
  requestedHeadSha,
  attemptRun,
  latestRun,
  jobsPage,
  currentHeadSha,
}) {
  if (!positive(requestedRunId) || !positive(requestedAttempt) || !validSha(requestedHeadSha)) {
    return receipt('unsupported-subject', 'Founder Control Room');
  }
  if (!runIdentityValid(attemptRun) ||
      attemptRun.id !== requestedRunId ||
      attemptRun.run_attempt !== requestedAttempt ||
      attemptRun.head_sha !== requestedHeadSha) {
    return receipt('attempt-identity-mismatch', 'SOL');
  }
  if (!latestRun ||
      latestRun.id !== requestedRunId ||
      latestRun.workflow_id !== attemptRun.workflow_id ||
      latestRun.head_sha !== requestedHeadSha ||
      !positive(latestRun.run_attempt)) {
    return receipt('attempt-identity-mismatch', 'SOL');
  }
  if (latestRun.run_attempt > requestedAttempt) {
    return receipt('superseded-attempt', 'Founder Control Room');
  }
  if (latestRun.run_attempt !== requestedAttempt ||
      latestRun.conclusion !== attemptRun.conclusion ||
      latestRun.status !== attemptRun.status) {
    return receipt('attempt-identity-mismatch', 'SOL');
  }
  if (!validSha(currentHeadSha)) return receipt('current-head-unknown', 'SOL');
  if (currentHeadSha !== requestedHeadSha) return receipt('historical-head', 'Founder Control Room');

  const classified = classifyCompletedAttempt(attemptRun, jobsPage);
  return {
    ...classified,
    exactAttemptVerified: !['unsupported-subject', 'evidence-missing'].includes(classified.disposition),
    headCurrent: true,
  };
}
