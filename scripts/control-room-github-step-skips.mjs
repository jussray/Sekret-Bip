// GitHub job success does not imply every step executed. Collect provider
// metadata only; the existing receipt builder supplies non-authorizing fields.
export function githubStepSkipInputs(job, trusted, command) {
  const steps = Array.isArray(job?.steps) ? job.steps : [];
  const jobName = job?.name || 'unnamed job';
  const providerId = value => Number.isSafeInteger(value) && value > 0 ? String(value) : 'unknown';
  const identity = `run:${providerId(trusted?.runId)}:attempt:${providerId(trusted?.runAttempt)}:job:${providerId(job?.id)}`;
  return steps.flatMap((step, index) => {
    if (step?.conclusion !== 'skipped') return [];
    const number = Number.isSafeInteger(step.number) && step.number > 0 ? step.number : index + 1;
    const name = step.name || 'unnamed step';
    return [{
      ...trusted,
      runner: 'github_actions_step',
      command,
      testId: `step:${identity}:${jobName}:${number}:${name}`,
      reason: 'GitHub reports a skipped step; reason not established by step metadata.',
      classification: 'step_skipped',
      job: jobName,
    }];
  });
}
