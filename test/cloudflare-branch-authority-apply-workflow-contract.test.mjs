import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { spawnSync } from 'node:child_process';

const applyWorkflow = await readFile(new URL('../.github/workflows/cloudflare-branch-authority-apply.yml', import.meta.url), 'utf8');
const auditWorkflow = await readFile(new URL('../.github/workflows/cloudflare-branch-authority.yml', import.meta.url), 'utf8');
const workerVerifier = await readFile(new URL('../scripts/verify-cloudflare-worker-branch-authority.mjs', import.meta.url), 'utf8');
const pagesVerifier = await readFile(new URL('../scripts/verify-cloudflare-pages-branch-authority.mjs', import.meta.url), 'utf8');
const targets = JSON.parse(await readFile(new URL('../config/cloudflare-targets.json', import.meta.url), 'utf8'));

test('provider topology preserves active Workers separately from the founder-gated alpha plan and Pages authority', () => {
  assert.equal(targets.production.worker.name, 'sekret-backend');
  assert.equal(targets.nonProduction.worker.name, 'sekret-backend-alpha');
  assert.equal(targets.nonProduction.worker.status, 'founder-gated-not-deployed');
  assert.equal(targets.nonProduction.worker.provisioningAuthority, 'explicit-founder-approval-required');
  assert.equal(targets.production.pages.name, 'sekret-bip');
  assert.deepEqual(targets.providerInventory.workers, ['bip', 'sekret-backend']);
  assert.deepEqual(targets.providerInventory.founderGatedPlannedWorkers, ['sekret-backend-alpha']);
  assert.deepEqual(targets.providerInventory.pages, ['sekret-bip']);
  assert.equal(targets.separateWorkerAuthorities.bip.status, 'founder-confirmed-renamed-from-sekret');
  assert.equal(targets.separateWorkerAuthorities.bip.previousName, 'sekret');
  assert.equal(targets.separateWorkerAuthorities.bip.routeBinding, 'provider-readback-required');
});

test('founder apply remains manual-only, exact-main pinned, and Production-environment gated', () => {
  assert.match(applyWorkflow, /workflow_dispatch:/);
  assert.doesNotMatch(applyWorkflow, /\npush:/);
  assert.match(applyWorkflow, /expected_main_sha:/);
  assert.match(applyWorkflow, /FIX_646_MAIN_ONLY_WORKER_BUILDS/);
  assert.match(applyWorkflow, /environment: Production/);
  assert.match(applyWorkflow, /CLOUDFLARE_WORKERS_BUILDS_API_TOKEN/);
  assert.match(applyWorkflow, /CLOUDFLARE_PAGES_READ_API_TOKEN/);
  assert.doesNotMatch(applyWorkflow, /CLOUDFLARE_API_TOKEN/);
});

test('founder repair mutates only canonical sekret-backend branch authority', () => {
  assert.match(applyWorkflow, /const productionWorker = 'sekret-backend'/);
  assert.match(applyWorkflow, /const alphaWorker = 'sekret-backend-alpha'/);
  assert.match(applyWorkflow, /const pagesProject = 'sekret-bip'/);
  assert.match(applyWorkflow, /alphaWorkerMutationPerformed: false/);
  assert.match(applyWorkflow, /pagesMutationPerformed: false/);
  assert.doesNotMatch(applyWorkflow, /method: 'DELETE'/);
  assert.equal(targets.separateWorkerAuthorities.bip.mutationPolicy, 'preserve-until-exact-provider-binding-proven');
});

test('Pages audit remains read-only, Production-bound, and uses only explicitly configured Cloudflare read credentials by capability', () => {
  assert.match(auditWorkflow, /environment: Production/);
  assert.match(auditWorkflow, /CLOUDFLARE_WORKERS_BUILDS_API_TOKEN/);
  assert.match(auditWorkflow, /CLOUDFLARE_API_TOKEN/);
  assert.match(auditWorkflow, /CLOUDFLARE_PAGES_READ_API_TOKEN/);
  assert.match(auditWorkflow, /verify-cloudflare-worker-branch-authority\.mjs/);
  assert.match(auditWorkflow, /verify-cloudflare-pages-branch-authority\.mjs/);
  assert.match(pagesVerifier, /CLOUDFLARE_PAGES_READ_API_TOKEN/);
  assert.match(pagesVerifier, /CLOUDFLARE_API_TOKEN/);
  assert.match(pagesVerifier, /CLOUDFLARE_WORKERS_BUILDS_API_TOKEN/);
  assert.match(pagesVerifier, /projectPath/);
  assert.match(pagesVerifier, /mutationPerformed: false/);
});

test('read-only audit observes bip separately while keeping backend branch repair isolated and alpha optional until approval', () => {
  assert.match(auditWorkflow, /Audit Cloudflare Worker and Pages Branch Authority/);
  assert.match(workerVerifier, /const separateWorker = 'bip'/);
  assert.match(workerVerifier, /const previousSeparateWorker = 'sekret'/);
  assert.match(workerVerifier, /const productionWorker = 'sekret-backend'/);
  assert.match(workerVerifier, /const alphaWorker = 'sekret-backend-alpha'/);
  assert.match(workerVerifier, /role: 'separate-protected'/);
  assert.match(workerVerifier, /expectedPresence: 'optional-until-founder-approved'/);
  assert.match(workerVerifier, /bindingAuthority: 'provider-readback-required'/);
  assert.match(workerVerifier, /mutationAuthorized: false/);
  assert.match(workerVerifier, /mode: 'read-only'/);
  assert.match(workerVerifier, /mutationPerformed: false/);
});

test('Workers Builds credential checks fail closed and reject account-owned tokens before provider reads', () => {
  assert.match(workerVerifier, /startsWith\('cfat_'\)/);
  assert.match(workerVerifier, /account-prefixed/);
  assert.match(workerVerifier, /startsWith\('cfut_'\)/);
  assert.match(workerVerifier, /user-prefixed/);
  assert.match(workerVerifier, /legacy-opaque/);
  assert.match(workerVerifier, /workers-builds-account-token-unsupported/);
  assert.match(workerVerifier, /Workers Builds API does not support account-owned API tokens/);
  assert.match(workerVerifier, /workers-builds-token-scope/);
  assert.match(workerVerifier, /token-verify-user/);
  assert.doesNotMatch(workerVerifier, /token-verify-account/);
  assert.match(workerVerifier, /token-leading-or-trailing-whitespace/);
  assert.match(workerVerifier, /token-bearer-prefix-stored/);
  assert.match(workerVerifier, /token-quoted-secret/);
  assert.match(workerVerifier, /probeWorkersRead/);
});

test('each apply job checks out the authorized SHA and sets up native Node 24 before executing repository scripts', () => {
  for (const job of ['preflight', 'apply']) {
    const section = applyWorkflow.split('  ' + job + ':\n')[1]?.split(/^  [a-z_]+:\s*$/m)[0];
    assert.ok(section, job);
    const auth = section.indexOf('test "$EXPECTED_MAIN_SHA" = "$GITHUB_SHA"');
    const checkout = section.indexOf('uses: actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09');
    const verify = section.indexOf('test "$(git rev-parse HEAD)" = "$GITHUB_SHA"');
    const setup = section.indexOf('uses: actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444');
    const provider = section.indexOf('node scripts/verify-cloudflare-pages-branch-authority.mjs');
    assert.ok(auth >= 0 && checkout > auth && verify > checkout && setup > verify && provider > setup, job);
    assert.ok(section.includes('persist-credentials: false'), job);
  }
  assert.doesNotMatch(applyWorkflow, /FORCE_JAVASCRIPT_ACTIONS_TO_NODE24/);
});

const inlinePrograms = [...applyWorkflow.matchAll(/^ {10}node( --input-type=module)? <<'NODE'\n([\s\S]*?)^ {10}NODE\s*$/gm)];

test('both embedded apply programs compile as native Node ESM', () => {
  assert.equal(inlinePrograms.length, 2);
  for (const [, mode, source] of inlinePrograms) {
    assert.equal(mode, ' --input-type=module');
    assert.doesNotMatch(source, /\brequire\s*\(/);
    const result = spawnSync(process.execPath, ['--input-type=module', '--check'], {
      input: source,
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  }
});

test('all three Workers Builds inventory reads use verified immutable script tags', () => {
  assert.equal(inlinePrograms.length, 2);
  const buildSelectors = ([,, source]) => [...source.matchAll(/\/builds\/workers\/([^/]+)\/builds\?per_page=50/g)]
    .map(([, selector]) => selector);
  assert.deepEqual(buildSelectors(inlinePrograms[0]), ['${productionTag}']);
  assert.deepEqual(buildSelectors(inlinePrograms[1]), [
    '${before.productionWorker.scriptTag}',
    '${before.productionWorker.scriptTag}',
  ]);
});
