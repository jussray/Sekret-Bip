import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildFirewallFingerprint, readOptionalJson } from '../scripts/build-firewall-fingerprint.mjs';

const head = 'a'.repeat(40);
const template = () => ({
  repository: 'jussray/Sekret-Bip',
  expectedSha: head,
  runId: '123',
  runAttempt: '1',
  policy: { version: '10', repository: 'jussray/Sekret-Bip', claims: { productionProtectionStatus: 'verified' } },
  release: {
    version: 5, complete: true, status: 'succeeded', commitSha: head,
    pagesRelease: { complete: true, commitSha: head },
    workerRuntime: { complete: true, healthOk: true, releaseSha: head },
  },
  outcomes: Object.fromEntries(['cloudflare_release', 'release_transport', 'backend_health', 'supabase_schema', 'supabase_management_identity', 'production_browser_observation', 'production_playwright'].map(k => [k, 'success'])),
});

test('even exact production witnesses and declared policy do not prove live firewall enforcement', () => {
  const proof = buildFirewallFingerprint(template());
  assert.equal(proof.exactReleaseEvidence, true);
  assert.equal(proof.status, 'UNVERIFIED');
  assert.equal(proof.liveEdgeEnforcement, 'UNVERIFIED');
  assert.equal(proof.authorizesRelease, false);
  assert.equal(proof.environment, 'production');
});

test('a conflicting Worker or Pages SHA fails even if the overall SHA matches', () => {
  const proof = template();
  for (const mutate of [
    (p) => { p.release.workerRuntime.releaseSha = 'b'.repeat(40); },
    (p) => { p.release.pagesRelease.commitSha = 'b'.repeat(40); },
  ]) {
    const evidence = structuredClone(proof);
    mutate(evidence);
    const built = buildFirewallFingerprint(evidence);
    assert.equal(built.status, 'FAIL');
    assert.equal(built.exactReleaseEvidence, false);
    assert.ok(built.reasons.includes('release_subject_mismatch'));
  }
});

test('retains observed failure separately from missing or unrecognized evidence', () => {
  const p = template();
  p.release = null;
  p.outcomes.backend_health = 'failure';
  p.outcomes.supabase_schema = 'provider echoed raw details';
  const proof = buildFirewallFingerprint(p);
  assert.equal(proof.status, 'FAIL');
  assert.equal(proof.witnesses.supabase_schema, 'not-observed');
  assert.doesNotMatch(JSON.stringify(proof), /provider echoed/);
  assert.ok(proof.reasons.includes('release_evidence_incomplete'));
});

test('requires a canonical repo and full SHA, and binds the fingerprint to the run attempt', () => {
  const p = template();
  assert.throws(() => buildFirewallFingerprint({ ...p, repository: 'other/other' }), /SUBJECT_INVALID/);
  assert.throws(() => buildFirewallFingerprint({ ...p, expectedSha: head.slice(0, 7) }), /SUBJECT_INVALID/);
  const f = buildFirewallFingerprint(p).fingerprint;
  assert.equal(f, buildFirewallFingerprint(p).fingerprint);
  assert.match(f, /^sha256:[a-f0-9]{64}$/);
  assert.notEqual(f, buildFirewallFingerprint({ ...p, runAttempt: '2' }).fingerprint);
});

test('existing production job retains evidence after its trust gate without adding release authority', () => {
  const workflow = readFileSync(new URL('../.github/workflows/deploy-cloudflare.yml', import.meta.url), 'utf8');
  const step = workflow.split('- name: Retain independent firewall evidence status')[1]?.split('- name: Upload deployment evidence')[0];
  assert.match(step ?? '', /steps\.trusted_current_main\.outcome == 'success'/);
  assert.match(step, /steps\.production_playwright\.outcome/);
  assert.match(step, /continue-on-error: true/);
  assert.doesNotMatch(step, /secrets\./);
  assert.match(workflow, /artifacts\/firewall-fingerprint\.json/);
});

test('rejects zero and coerced evidence identities', () => {
  for (const [key, value] of [
    ['expectedSha', '0'.repeat(40)], ['expectedSha', [head]],
    ['runId', '0'], ['runAttempt', '01'], ['runId', [123]], ['runAttempt', 0],
  ]) {
    assert.throws(() => buildFirewallFingerprint({ ...template(), [key]: value }), /SUBJECT_INVALID/);
  }
});

test('accepts canonical run identifiers without authorizing release', () => {
  for (const id of ['123', 123]) {
    const result = buildFirewallFingerprint({ ...template(), runId: id });
    assert.equal(result.workflowRunId, '123');
    assert.equal(result.authorizesRelease, false);
  }
});

test('firewall receipt CLI uses only approved fixed event codes', async () => {
  const { scanAddedLines } = await import('../scripts/audit-sauce-guard-logging.mjs');
  const filename = 'scripts/build-firewall-fingerprint.mjs';
  const source = readFileSync(new URL('../' + filename, import.meta.url), 'utf8');
  const lines = source.split('\n');
  const diff = ['+++ b/' + filename, '@@ -0,0 +1,' + lines.length + ' @@', ...lines.map(line => '+' + line)].join('\n');
  assert.deepEqual(scanAddedLines(diff, { [filename]: source }), []);
});

for (const outcome of ['failure', 'cancelled', 'skipped', undefined]) {
  test(`unobserved current release (${outcome}) cannot attest exact evidence`, () => {
    const input = template();
    input.outcomes.cloudflare_release = outcome;
    const result = buildFirewallFingerprint(input);
    assert.equal(result.exactReleaseEvidence, false);
    assert.ok(result.reasons.includes('release_evidence_incomplete'));
    assert.equal(result.authorizesRelease, false);
  });
}

test('successful exact release remains independently observed when a different witness fails', () => {
  const input = template();
  input.outcomes.production_playwright = 'failure';
  const result = buildFirewallFingerprint(input);
  assert.equal(result.exactReleaseEvidence, true);
  assert.equal(result.status, 'FAIL');
  assert.equal(result.authorizesRelease, false);
});

for (const witness of ['supabase_management_identity', 'production_browser_observation']) {
  test(`retains ${witness} failure independently of green release identity`, () => {
    const input = template();
    const before = buildFirewallFingerprint(input);
    input.outcomes[witness] = 'failure';
    const proof = buildFirewallFingerprint(input);
    assert.equal(proof.witnesses[witness], 'failure');
    assert.equal(proof.exactReleaseEvidence, true);
    assert.equal(proof.status, 'FAIL');
    assert.notEqual(proof.fingerprint, before.fingerprint);
    assert.equal(proof.liveEdgeEnforcement, 'UNVERIFIED');
    assert.equal(proof.authorizesRelease, false);
    const workflow = readFileSync(new URL('../.github/workflows/deploy-cloudflare.yml', import.meta.url), 'utf8');
    const evidenceStep = workflow.split('- name: Retain independent firewall evidence status')[1]?.split('- name: Upload deployment evidence')[0] ?? '';
    assert.ok(evidenceStep.includes(`steps.${witness}.outcome`));
  });
}

test('optional evidence reads enforce size and regular file boundaries', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bip-firewall-evidence-'));
  const file = join(dir, 'evidence.json');
  try {
    assert.equal(readOptionalJson(file), null);
    assert.equal(readOptionalJson(dir), null);
    writeFileSync(file, '{malformed');
    assert.equal(readOptionalJson(file), null);
    writeFileSync(file, 'true' + ' '.repeat(999_996));
    assert.equal(readOptionalJson(file), true);
    writeFileSync(file, 'true' + ' '.repeat(999_997));
    assert.equal(readOptionalJson(file), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('guardian workflow pins the upstream Supabase setup action by commit', () => {
  const workflow = readFileSync(new URL('../.github/workflows/safety-alert-guardian-boundary.yml', import.meta.url), 'utf8');
  assert.match(workflow, /uses: supabase\/setup-cli@[a-f0-9]{40}(?:\s|$)/);
});
