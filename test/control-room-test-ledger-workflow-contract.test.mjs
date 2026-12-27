import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const workflow = readFileSync('.github/workflows/control-room-test-ledger.yml', 'utf8');
const ci = readFileSync('.github/workflows/control-room-test-ledger-ci.yml', 'utf8');

test('Control Room Test Ledger workflow is exact-head, credential-minimal, and action-pinned', () => {
  for (const required of [
    'EXPECTED_HEAD_SHA: ${{ github.sha }}',
    'ref: ${{ env.EXPECTED_HEAD_SHA }}',
    'persist-credentials: false',
    'test "$actual" = "$EXPECTED_HEAD_SHA"',
    'actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09',
    'actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444',
    'actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f',
    'actions: read',
    'GITHUB_TOKEN: ${{ github.token }}',
    'name: control-room-test-ledger-${{ env.EXPECTED_HEAD_SHA }}',
  ]) {
    assert.ok(workflow.includes(required), `missing test-ledger workflow contract: ${required}`);
  }

  assert.equal(
    (workflow.match(/persist-credentials: false/g) || []).length,
    2,
    'both checkout steps must disable persisted credentials',
  );
  assert.ok(!/uses:\s+actions\/(?:checkout|setup-node|upload-artifact)@v\d+/u.test(workflow), 'test-ledger actions must be SHA-pinned');
  assert.ok(!workflow.includes('persist-credentials: true'), 'test-ledger checkout credentials must not persist');
});

test('failed observations still produce local sanitized evidence without masking failure or widening relay authority', () => {
  for (const required of [
  "id: observe-ledger",
  "- name: Normalize ledger to federated proof\n        id: normalize-proof\n        if: ${{ !cancelled() && (steps.observe-ledger.outcome == 'success' || steps.observe-ledger.outcome == 'failure') && hashFiles('artifacts/control-room-test-ledger.json') != '' }}",
  "- name: Upload sanitized juss-proof receipt\n        id: upload-proof\n        if: ${{ !cancelled() && steps.normalize-proof.outcome == 'success' && hashFiles('artifacts/control-room-juss-proof.json') != '' }}"
]) {
    assert.ok(workflow.includes(required), 'missing failure evidence condition: ' + required);
  }
  assert.ok(!workflow.includes('continue-on-error: true'));
  assert.ok(workflow.includes("if: ${{ !cancelled() && steps.normalize-proof.outcome == 'success' && steps.upload-proof.outcome == 'success' && github.event_name == 'push' && github.ref == 'refs/heads/main' }}"));
});

test('trusted main can relay a failed observation only after sanitized receipt upload succeeds', () => {
  const relay = workflow.split('      - name: Relay sanitized proof through FCR to Chief\n')[1];
  assert.ok(relay?.startsWith("        if: ${{ !cancelled() && steps.verify-relay-head.outcome == 'success' && steps.normalize-proof.outcome == 'success' && steps.upload-proof.outcome == 'success' && github.event_name == 'push' && github.ref == 'refs/heads/main' }}\n"));
  assert.ok(!relay.includes("continue-on-error: true"));
});


test('trusted-main FCR relay crosses Cloudflare Access with service auth while retaining GitHub OIDC application identity', () => {
  const relay = workflow.split('      - name: Relay sanitized proof through FCR to Chief\n')[1];
  assert.ok(relay, 'FCR relay step must exist');

  for (const required of [
    'CLOUDFLARE_ACCESS_CLIENT_ID: ${{ secrets.CLOUDFLARE_ACCESS_CLIENT_ID }}',
    'CLOUDFLARE_ACCESS_CLIENT_SECRET: ${{ secrets.CLOUDFLARE_ACCESS_CLIENT_SECRET }}',
    "import { resolveCloudflareAccessServiceAuth } from './scripts/cloudflare-access-service-auth.mjs';",
    'const accessAuth = resolveCloudflareAccessServiceAuth(process.env);',
    "throw new Error('FCR_PROOF_RELAY_ACCESS_SERVICE_AUTH_REQUIRED')",
    '...accessAuth.headers',
    'Authorization: `Bearer ${oidcPayload.value}`',
  ]) {
    assert.ok(relay.includes(required), 'missing layered FCR relay auth contract: ' + required);
  }

  assert.ok(
    relay.indexOf('...accessAuth.headers') < relay.indexOf('Authorization: `Bearer ${oidcPayload.value}`'),
    'Cloudflare Access headers and GitHub OIDC must be applied together on the relay request',
  );
  assert.doesNotMatch(relay, /console\.log\([^\n]*(?:CLOUDFLARE_ACCESS_CLIENT|CF-Access-Client)/);
});

test('Bip and the independent FCR observer use the same inclusive check scope', () => {
  const manifest = JSON.parse(readFileSync('.control-room/test-ledger.manifest.json', 'utf8'));
  assert.equal(manifest.source.includeAllDiscoveredChecks, true);
  // Founder ruling 2026-12-16 (clear the gates): exactly one exclusion — the
  // Merge Membrane workflow-startup record. Any further exclusion must be
  // ruled and pinned here; real check runs stay inclusive.
  assert.deepEqual(manifest.source.excludedChecks.map((entry) => entry.workflowStartupName),
    ['GitHub Merge Membrane']);
  assert.ok(manifest.source.excludedChecks.every((entry) => !entry.checkName));
  assert.equal(manifest.policy.failed, 'block');
});

test('proof relay errors never log provider bodies or follow redirects', () => {
  const relay = workflow.split('      - name: Relay sanitized proof through FCR to Chief\n')[1];
  assert.ok(relay);
  assert.equal((relay.match(/redirect: 'error'/g) || []).length, 2);
  assert.ok(!/oidcText|relayText|\.text\(\)/.test(relay));
  assert.ok(relay.includes("'unverified-edge'"));
  assert.ok(relay.includes('relay.sourceReceiptId !== JSON.parse(proof).receiptId'));
  assert.ok(relay.includes("relay.contract !== 'juss/bip-fcr-chief-evidence@v1'"));
});

test('only exact-main push ledger binds Production; ordinary CI cannot acquire relay credentials', () => {
  assert.match(workflow, /^on:\n  push:\n    branches: \[main\]\n\npermissions:/m);
  assert.match(workflow, /publish-ledger:\n[^]*?environment:\n      name: Production\n      deployment: false/);
  assert.match(workflow, /github\.repository == 'jussray\/Sekret-Bip' && github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
  assert.match(workflow, /git ls-remote origin refs\/heads\/main[\s\S]+test "\$current" = "\$EXPECTED_HEAD_SHA"/);
  for (const event of ['pull_request:', 'repository_dispatch:', 'workflow_dispatch:']) {
    assert.ok(ci.includes(event));
  }
  assert.doesNotMatch(ci, /(?:^  push:|\benvironment:|\bid-token:|\bsecrets\.|FCR_BIP_PROOF_URL)/m);
  assert.match(ci, /head\.sha \|\| github\.sha/);
  const shared = (source) => source.split('      - name: Check out exact head\n')[2].split('      - name: Require current main before using relay secrets')[0].trim();
  assert.equal(shared(workflow), shared(ci), 'both lanes retain identical ledger and upload behavior');
});

test('production and credential-free ledger workflows have unique names and both report failures', () => {
  const router = readFileSync('.github/workflows/control-room-github-failures.yml', 'utf8');
  const getName = (source) => /^name: (.+)$/m.exec(source)?.[1];
  assert.equal(getName(workflow), 'Control Room Test Ledger');
  assert.equal(getName(ci), 'Control Room Test Ledger CI');
  const subscriptions = router.split('    workflows:\n')[1].split('    types:')[0];
  for (const source of [workflow, ci]) {
    assert.ok(subscriptions.split('\n').includes('      - ' + getName(source)));
  }
});


test('NeuraLegion DAST is skipped until an isolated preview is explicitly approved', () => {
  const scan = readFileSync('.github/workflows/neuralegion.yml', 'utf8');
  assert.match(scan, /neuralegion_scan:\n\s+# DAST runs only after an owner explicitly approves an isolated preview\.\n\s+# Unconfigured provider credentials are reported as skipped, never as a scan pass\.\n\s+if: \\$\{\\{ vars\\.NEURALEGION_ISOLATED_TARGET_APPROVED == 'true' \\}\\}/);
  assert.ok(scan.includes("if (!SCAN_TOKEN) throw new Error('NEURALEGION_TOKEN is not configured')"));
  assert.ok(scan.includes("if (ISOLATED_TARGET_APPROVED !== 'true') throw new Error('An explicitly approved isolated Bip preview is required')"));
  assert.ok(scan.includes('Only an explicitly configured isolated Bip Pages preview is permitted'));
});
