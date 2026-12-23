import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, mkdirSync, openSync, readSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const REPOSITORY = 'jussray/Sekret-Bip';
const OUTCOMES = new Set(['success', 'failure', 'cancelled', 'skipped']);
const WITNESSES = [
  'cloudflare_release', 'release_transport', 'backend_health',
  'supabase_schema', 'supabase_management_identity',
  'production_browser_observation', 'production_playwright',
];
const SHA = /^[a-f0-9]{40}$/u;
const validRunIdentity = value =>
  (typeof value === 'string' && /^[1-9][0-9]*$/u.test(value)) ||
  (Number.isSafeInteger(value) && value > 0);

// Evidence only: this release workflow does not independently observe live
// edge enforcement. An exact release and a checked-in policy cannot prove it.
export function buildFirewallFingerprint({ repository, expectedSha, runId, runAttempt, policy, release, outcomes }) {
  if (repository !== REPOSITORY || typeof expectedSha !== 'string' ||
      !SHA.test(expectedSha) || expectedSha === '0'.repeat(40) ||
      !validRunIdentity(runId) || !validRunIdentity(runAttempt)) {
    throw new Error('FIREWALL_FINGERPRINT_SUBJECT_INVALID');
  }
  const reasons = [];
  const policyValid = policy?.repository === REPOSITORY && String(policy.version) === '10';
  if (!policyValid) reasons.push('policy_identity_invalid');
  const releaseShas = [release?.commitSha, release?.pagesRelease?.commitSha, release?.workerRuntime?.releaseSha];
  const mismatch = releaseShas.some(sha => sha != null && sha !== '' && sha !== expectedSha);
  if (mismatch) reasons.push('release_subject_mismatch');
  const exactReleaseEvidence = outcomes?.cloudflare_release === 'success' &&
    !mismatch && releaseShas.every(sha => sha === expectedSha) &&
    release?.version === 5 && release.complete === true && release.status === 'succeeded' &&
    release.pagesRelease?.complete === true && release.workerRuntime?.complete === true &&
    release.workerRuntime?.healthOk === true;
  if (!exactReleaseEvidence && !mismatch) reasons.push('release_evidence_incomplete');
  const witnesses = Object.fromEntries(WITNESSES.map(name => [
    name, OUTCOMES.has(outcomes?.[name]) ? outcomes[name] : 'not-observed',
  ]));
  const failed = Object.values(witnesses).some(state => state === 'failure' || state === 'cancelled');
  if (failed) reasons.push('release_witness_failed');
  if (Object.values(witnesses).some(state => state === 'skipped' || state === 'not-observed')) {
    reasons.push('release_witness_not_observed');
  }
  reasons.push('independent_edge_enforcement_not_observed');
  const receipt = {
    schema: 'bip/firewall-fingerprint@v1',
    repository, environment: 'production', expectedSha, workflowRunId: String(runId), workflowRunAttempt: String(runAttempt),
    status: !policyValid || mismatch || failed ? 'FAIL' : 'UNVERIFIED',
    exactReleaseEvidence, witnesses,
    liveEdgeEnforcement: 'UNVERIFIED',
    authorizesRelease: false,
    reasons,
  };
  return { ...receipt, fingerprint: 'sha256:' + createHash('sha256').update(JSON.stringify(receipt)).digest('hex') };
}

export function readOptionalJson(file) {
  let fd;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK);
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > 1_000_000) return null;

    // Read from the inspected descriptor and cap the bytes even if it grows.
    const buffer = Buffer.alloc(1_000_001);
    let size = 0;
    while (size < buffer.length) {
      const count = readSync(fd, buffer, size, buffer.length - size, null);
      if (count === 0) return JSON.parse(buffer.toString('utf8', 0, size));
      size += count;
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const env = process.env;
  try {
    const output = 'artifacts/firewall-fingerprint.json';
    const receipt = buildFirewallFingerprint({
      repository: env.GITHUB_REPOSITORY,
      expectedSha: env.EXPECTED_RELEASE_SHA,
      runId: env.GITHUB_RUN_ID,
      runAttempt: env.GITHUB_RUN_ATTEMPT,
      policy: readOptionalJson('security/firewall-v10.policy.json'),
      release: readOptionalJson(env.CLOUDFLARE_EVIDENCE_PATH || 'artifacts/cloudflare-native-deploy.json'),
      outcomes: JSON.parse(env.FIREWALL_WITNESS_OUTCOMES || '{}'),
    });
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, JSON.stringify(receipt, null, 2) + '\n');
    if (receipt.status === 'FAIL') console.log('FIREWALL_FINGERPRINT_RETAINED_FAIL');
    else console.log('FIREWALL_FINGERPRINT_RETAINED_UNVERIFIED');
  } catch {
    console.error('FIREWALL_FINGERPRINT_NOT_RETAINED');
    process.exitCode = 1;
  }
}
