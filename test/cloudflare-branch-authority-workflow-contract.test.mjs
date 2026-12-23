import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const workflow = await readFile(new URL('../.github/workflows/cloudflare-branch-authority.yml', import.meta.url), 'utf8');
const workerVerifierUrl = new URL('../scripts/verify-cloudflare-worker-branch-authority.mjs', import.meta.url);
const workerVerifier = await readFile(workerVerifierUrl, 'utf8');

test('Cloudflare branch-authority workflow is read-only, exact-main gated, Production-bound, and observes bip plus backend', () => {
  assert.match(workflow, /Audit Cloudflare Worker and Pages Branch Authority/);
  assert.match(workflow, /Verify exact current main before provider credential use/);
  assert.match(workflow, /environment: Production/);
  assert.match(workflow, /persist-credentials: false/);
  assert.match(workflow, /CLOUDFLARE_WORKERS_BUILDS_API_TOKEN/);
  assert.match(workflow, /Two-phase credential migration/);
  assert.match(workflow, /CLOUDFLARE_API_TOKEN:\s*\$\{\{/);
  assert.match(workflow, /CLOUDFLARE_PAGES_READ_API_TOKEN/);
  assert.match(workerVerifier, /fallbackTokenRaw/);
  assert.match(workerVerifier, /CLOUDFLARE_API_TOKEN/);
  assert.match(workflow, /Require both independent provider readbacks/);
  assert.match(workerVerifier, /schemaVersion: 13/);
  assert.match(workerVerifier, /const separateWorker = 'bip'/);
  assert.match(workerVerifier, /const previousSeparateWorker = 'sekret'/);
  assert.match(workerVerifier, /const productionWorker = 'sekret-backend'/);
  assert.match(workerVerifier, /expectedPresence: 'optional-until-founder-approved'/);
  assert.match(workerVerifier, /alphaMatches\.length > 1/);
  assert.match(workerVerifier, /account-prefixed/);
  assert.match(workerVerifier, /workers-builds-account-token-unsupported/);
  assert.match(workerVerifier, /token-verify-user/);
  assert.doesNotMatch(workerVerifier, /token-verify-account/);
  assert.match(workerVerifier, /builds\/workers\/\$\{separateTag\}\/triggers/);
  assert.match(workerVerifier, /builds\/workers\/\$\{productionTag\}\/triggers/);
  assert.match(workerVerifier, /separateBuildConnectionMainOnly/);
  assert.doesNotMatch(workflow, /method:\s*['\"]?(?:PUT|PATCH|DELETE)/i);
});

test('Worker authority verifier rejects account-owned tokens before any provider request', async () => {
  const originalFetch = globalThis.fetch;
  const envKeys = ['CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_WORKERS_BUILDS_API_TOKEN','CLOUDFLARE_API_TOKEN','EVIDENCE_PATH','GITHUB_REF','GITHUB_SHA'];
  const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const tempDir = await mkdtemp(join(tmpdir(), 'bip-cloudflare-account-token-'));
  const evidencePath = join(tempDir, 'receipt.json');
  const dedicated = 'cfat_account_owned_token';
  const seen = [];
  process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account';
  process.env.CLOUDFLARE_WORKERS_BUILDS_API_TOKEN = dedicated;
  delete process.env.CLOUDFLARE_API_TOKEN;
  process.env.EVIDENCE_PATH = evidencePath;
  process.env.GITHUB_REF = 'refs/heads/main';
  process.env.GITHUB_SHA = '1111111111111111111111111111111111111111';
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    throw new Error(`Provider request must not occur for account-owned Workers Builds credential: ${url}`);
  };
  let thrown;
  try { await import(`${workerVerifierUrl.href}?cfat-test=${Date.now()}`); } catch (error) { thrown = error; }
  finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  }
  try {
    assert.ok(thrown instanceof Error);
    assert.equal(seen.length, 0);
    const raw = await readFile(evidencePath, 'utf8');
    const receipt = JSON.parse(raw);
    assert.equal(receipt.failure?.code, 'workers-builds-account-token-unsupported');
    assert.equal(receipt.failure?.tokenShape, 'account-prefixed');
    assert.equal(receipt.credential.selectedShape, null);
    assert.ok(receipt.credential.attempts.some((attempt) => attempt.probe === 'workers-builds-token-scope' && attempt.result === 'rejected-preflight'));
    assert.equal(raw.includes(dedicated), false);
  } finally { await rm(tempDir, { recursive: true, force: true }); }
});

test('Worker authority verifier does not fall back to account verification for legacy opaque tokens', async () => {
  const originalFetch = globalThis.fetch;
  const envKeys = ['CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_WORKERS_BUILDS_API_TOKEN','CLOUDFLARE_API_TOKEN','EVIDENCE_PATH','GITHUB_REF','GITHUB_SHA'];
  const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const tempDir = await mkdtemp(join(tmpdir(), 'bip-cloudflare-legacy-user-token-'));
  const evidencePath = join(tempDir, 'receipt.json');
  const dedicated = 'legacyOpaqueTokenValue1234567890';
  const seen = [];
  process.env.CLOUDFLARE_ACCOUNT_ID = 'legacy-account';
  process.env.CLOUDFLARE_WORKERS_BUILDS_API_TOKEN = dedicated;
  delete process.env.CLOUDFLARE_API_TOKEN;
  process.env.EVIDENCE_PATH = evidencePath;
  process.env.GITHUB_REF = 'refs/heads/main';
  process.env.GITHUB_SHA = '1212121212121212121212121212121212121212';
  globalThis.fetch = async (url, options = {}) => {
    const text = String(url);
    seen.push(text);
    const auth = String(options.headers?.Authorization || '').replace(/^Bearer /, '');
    assert.equal(auth, dedicated);
    if (text.endsWith('/user/tokens/verify')) return { ok: false, status: 400, json: async () => ({ success: false, errors: [{ code: 6003 }] }) };
    throw new Error(`Unexpected request: ${text}`);
  };
  let thrown;
  try { await import(`${workerVerifierUrl.href}?legacy-user-test=${Date.now()}`); } catch (error) { thrown = error; }
  finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  }
  try {
    assert.ok(thrown instanceof Error);
    assert.equal(seen.length, 1);
    assert.ok(seen[0].endsWith('/user/tokens/verify'));
    const raw = await readFile(evidencePath, 'utf8');
    const receipt = JSON.parse(raw);
    assert.equal(receipt.failure?.code, 'token-not-active-or-invalid');
    assert.equal(receipt.failure?.tokenShape, 'legacy-opaque');
    assert.equal(receipt.credential.selectedShape, null);
    assert.ok(receipt.credential.attempts.some((attempt) => attempt.probe === 'token-verify-user' && attempt.result === 'rejected'));
    assert.equal(receipt.credential.attempts.some((attempt) => attempt.probe === 'token-verify-account'), false);
    assert.equal(raw.includes(dedicated), false);
  } finally { await rm(tempDir, { recursive: true, force: true }); }
});

test('Worker authority verifier retains the previous general read token when the dedicated token is not yet provider-valid', async () => {
  const originalFetch = globalThis.fetch;
  const envKeys = ['CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_WORKERS_BUILDS_API_TOKEN','CLOUDFLARE_API_TOKEN','EVIDENCE_PATH','GITHUB_REF','GITHUB_SHA'];
  const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const tempDir = await mkdtemp(join(tmpdir(), 'bip-cloudflare-fallback-'));
  const evidencePath = join(tempDir, 'receipt.json');
  const accountId = 'fallback-account';
  const dedicated = 'legacyInvalidDedicatedToken1234567890';
  const general = 'cfut_active_general_read_token';
  const tags = { bip: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'sekret-backend': 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' };
  process.env.CLOUDFLARE_ACCOUNT_ID = accountId;
  process.env.CLOUDFLARE_WORKERS_BUILDS_API_TOKEN = dedicated;
  process.env.CLOUDFLARE_API_TOKEN = general;
  process.env.EVIDENCE_PATH = evidencePath;
  process.env.GITHUB_REF = 'refs/heads/main';
  process.env.GITHUB_SHA = '2121212121212121212121212121212121212121';

  globalThis.fetch = async (url, options = {}) => {
    const text = String(url);
    const auth = String(options.headers?.Authorization || '').replace(/^Bearer /, '');

    if (auth === dedicated && text.endsWith('/user/tokens/verify')) {
      return { ok: false, status: 400, json: async () => ({ success: false, errors: [{ code: 6003 }] }) };
    }

    assert.equal(auth, general);
    if (text.endsWith('/user/tokens/verify')) return { ok: true, status: 200, json: async () => ({ success: true, result: { status: 'active' } }) };
    if (text.endsWith(`/accounts/${accountId}/workers/scripts`)) return { ok: true, status: 200, json: async () => ({ success: true, result: Object.entries(tags).map(([id, tag]) => ({ id, tag })) }) };
    if (text.endsWith(`/builds/workers/${tags.bip}/triggers`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [{ trigger_uuid:'bip-trigger', branch_includes:['main'], branch_excludes:[], build_command:'', deploy_command:'npm run deploy:bip', deleted_on:null }] }) };
    if (text.endsWith(`/builds/workers/${tags.bip}/builds?per_page=50`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [] }) };
    if (text.endsWith(`/builds/workers/${tags['sekret-backend']}/triggers`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [{ trigger_uuid:'prod-trigger', branch_includes:['main'], branch_excludes:[], build_command:'', deploy_command:'npm run deploy:api:production', deleted_on:null }] }) };
    if (text.endsWith(`/builds/workers/${tags['sekret-backend']}/builds?per_page=50`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [] }) };
    throw new Error(`Unexpected request: ${text}`);
  };

  let thrown;
  try { await import(`${workerVerifierUrl.href}?fallback-test=${Date.now()}`); } catch (error) { thrown = error; }
  finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  }

  try {
    assert.equal(thrown, undefined);
    const raw = await readFile(evidencePath, 'utf8');
    const receipt = JSON.parse(raw);
    assert.equal(receipt.status, 'verified');
    assert.equal(receipt.credential.selectedSource, 'CLOUDFLARE_API_TOKEN');
    assert.ok(receipt.credential.attempts.some((attempt) => attempt.source === 'CLOUDFLARE_WORKERS_BUILDS_API_TOKEN' && attempt.result === 'rejected'));
    assert.ok(receipt.credential.attempts.some((attempt) => attempt.source === 'CLOUDFLARE_API_TOKEN' && attempt.result === 'accepted'));
    assert.equal(raw.includes(dedicated), false);
    assert.equal(raw.includes(general), false);
  } finally { await rm(tempDir, { recursive: true, force: true }); }
});

test('Worker authority verifier requires the dedicated user token and verifies main-only Builds authority by Worker tag', async () => {
  const originalFetch = globalThis.fetch;
  const envKeys = ['CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_WORKERS_BUILDS_API_TOKEN','CLOUDFLARE_API_TOKEN','EVIDENCE_PATH','GITHUB_REF','GITHUB_SHA'];
  const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const tempDir = await mkdtemp(join(tmpdir(), 'bip-cloudflare-dedicated-'));
  const evidencePath = join(tempDir, 'receipt.json');
  const accountId = 'dedicated-account';
  const dedicated = 'cfut_active_user_token';
  const general = 'cfut_general_must_not_be_used';
  const tags = { bip: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'sekret-backend': 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'sekret-backend-alpha': 'cccccccccccccccccccccccccccccccc' };
  process.env.CLOUDFLARE_ACCOUNT_ID = accountId;
  process.env.CLOUDFLARE_WORKERS_BUILDS_API_TOKEN = dedicated;
  process.env.CLOUDFLARE_API_TOKEN = general;
  process.env.EVIDENCE_PATH = evidencePath;
  process.env.GITHUB_REF = 'refs/heads/main';
  process.env.GITHUB_SHA = '2222222222222222222222222222222222222222';
  globalThis.fetch = async (url, options = {}) => {
    const auth = String(options.headers?.Authorization || '').replace(/^Bearer /, '');
    assert.equal(auth, dedicated);
    const text = String(url);
    if (text.endsWith('/user/tokens/verify')) return { ok: true, status: 200, json: async () => ({ success: true, result: { status: 'active' } }) };
    if (text.includes(`/accounts/${accountId}/workers/scripts`)) return { ok: true, status: 200, json: async () => ({ success: true, result: Object.entries(tags).map(([id, tag]) => ({ id, tag })) }) };
    if (text.endsWith(`/builds/workers/${tags.bip}/triggers`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [{ trigger_uuid:'bip-trigger', branch_includes:['main'], branch_excludes:[], build_command:'', deploy_command:'npm run deploy:bip', deleted_on:null }] }) };
    if (text.endsWith(`/builds/workers/${tags.bip}/builds?per_page=50`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [] }) };
    if (text.endsWith(`/builds/workers/${tags['sekret-backend']}/triggers`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [{ trigger_uuid:'prod-trigger', branch_includes:['main'], branch_excludes:[], build_command:'', deploy_command:'npm run deploy:api:production', deleted_on:null }] }) };
    if (text.endsWith(`/builds/workers/${tags['sekret-backend']}/builds?per_page=50`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [] }) };
    if (text.endsWith(`/builds/workers/${tags['sekret-backend-alpha']}/triggers`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [] }) };
    throw new Error(`Unexpected request: ${text}`);
  };
  let thrown;
  try { await import(`${workerVerifierUrl.href}?dedicated-test=${Date.now()}`); } catch (error) { thrown = error; }
  finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  }
  try {
    assert.equal(thrown, undefined);
    const raw = await readFile(evidencePath, 'utf8');
    const receipt = JSON.parse(raw);
    assert.equal(receipt.status, 'verified');
    assert.equal(receipt.credential.selectedSource, 'CLOUDFLARE_WORKERS_BUILDS_API_TOKEN');
    assert.equal(receipt.credential.selectedShape, 'user-prefixed');
    assert.equal(receipt.separateWorker.name, 'bip');
    assert.equal(receipt.separateWorker.previousName, 'sekret');
    assert.equal(receipt.separateWorker.scriptTag, tags.bip);
    assert.equal(receipt.separateWorker.buildConnectionState, 'main-only');
    assert.equal(receipt.separateWorker.verifiedSafeBuildAuthority, true);
    assert.equal(receipt.productionWorker.scriptTag, tags['sekret-backend']);
    assert.equal(receipt.productionWorker.verifiedMainOnly, true);
    assert.equal(receipt.alphaWorker.observed, true);
    assert.equal(receipt.alphaWorker.scriptTag, tags['sekret-backend-alpha']);
    assert.equal(raw.includes(dedicated), false);
    assert.equal(raw.includes(general), false);
  } finally { await rm(tempDir, { recursive: true, force: true }); }
});

test('Worker authority verifier treats an undeployed founder-gated alpha as valid while still proving active Workers', async () => {
  const originalFetch = globalThis.fetch;
  const envKeys = ['CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_WORKERS_BUILDS_API_TOKEN','CLOUDFLARE_API_TOKEN','EVIDENCE_PATH','GITHUB_REF','GITHUB_SHA'];
  const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const tempDir = await mkdtemp(join(tmpdir(), 'bip-cloudflare-alpha-absent-'));
  const evidencePath = join(tempDir, 'receipt.json');
  const accountId = 'alpha-absent-account';
  const dedicated = 'cfut_active_user_token_alpha_absent';
  const tags = { bip: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'sekret-backend': 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' };
  process.env.CLOUDFLARE_ACCOUNT_ID = accountId;
  process.env.CLOUDFLARE_WORKERS_BUILDS_API_TOKEN = dedicated;
  delete process.env.CLOUDFLARE_API_TOKEN;
  process.env.EVIDENCE_PATH = evidencePath;
  process.env.GITHUB_REF = 'refs/heads/main';
  process.env.GITHUB_SHA = '3333333333333333333333333333333333333333';
  globalThis.fetch = async (url, options = {}) => {
    const auth = String(options.headers?.Authorization || '').replace(/^Bearer /, '');
    assert.equal(auth, dedicated);
    const text = String(url);
    if (text.endsWith('/user/tokens/verify')) return { ok: true, status: 200, json: async () => ({ success: true, result: { status: 'active' } }) };
    if (text.endsWith(`/accounts/${accountId}/workers/scripts`)) return { ok: true, status: 200, json: async () => ({ success: true, result: Object.entries(tags).map(([id, tag]) => ({ id, tag })) }) };
    if (text.endsWith(`/builds/workers/${tags.bip}/triggers`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [{ trigger_uuid:'bip-trigger', branch_includes:['main'], branch_excludes:[], build_command:'', deploy_command:'npm run deploy:bip', deleted_on:null }] }) };
    if (text.endsWith(`/builds/workers/${tags.bip}/builds?per_page=50`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [] }) };
    if (text.endsWith(`/builds/workers/${tags['sekret-backend']}/triggers`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [{ trigger_uuid:'prod-trigger', branch_includes:['main'], branch_excludes:[], build_command:'', deploy_command:'npm run deploy:api:production', deleted_on:null }] }) };
    if (text.endsWith(`/builds/workers/${tags['sekret-backend']}/builds?per_page=50`)) return { ok: true, status: 200, json: async () => ({ success: true, result: [] }) };
    throw new Error(`Unexpected request: ${text}`);
  };
  let thrown;
  try { await import(`${workerVerifierUrl.href}?alpha-absent-test=${Date.now()}`); } catch (error) { thrown = error; }
  finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  }
  try {
    assert.equal(thrown, undefined);
    const raw = await readFile(evidencePath, 'utf8');
    const receipt = JSON.parse(raw);
    assert.equal(receipt.status, 'verified');
    assert.equal(receipt.workersAuthorityVerified, true);
    assert.equal(receipt.alphaWorker.observed, false);
    assert.equal(receipt.alphaWorker.scriptTag, null);
    assert.equal(receipt.alphaWorker.activeTriggerCount, 0);
    assert.equal(receipt.alphaWorker.deploymentState, 'not-deployed-until-founder-approved');
    assert.equal(raw.includes(dedicated), false);
  } finally { await rm(tempDir, { recursive: true, force: true }); }
});
async function workerCollectionFixture({ invalidPath = null, invalidResult, omitResult = false } = {}) {
  const originalFetch = globalThis.fetch;
  const envKeys = ['CLOUDFLARE_ACCOUNT_ID','CLOUDFLARE_WORKERS_BUILDS_API_TOKEN','CLOUDFLARE_API_TOKEN','EVIDENCE_PATH','GITHUB_REF','GITHUB_SHA'];
  const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  const tempDir = await mkdtemp(join(tmpdir(), 'bip-cloudflare-collection-shape-'));
  const evidencePath = join(tempDir, 'receipt.json');
  const accountId = 'collection-shape-fixture';
  const token = 'cfut_synthetic_collection_shape';
  const tags = { bip: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'sekret-backend': 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'sekret-backend-alpha': 'cccccccccccccccccccccccccccccccc' };
  const lists = {
    '/bip/triggers': [],
    '/bip/builds': [],
    '/sekret-backend/triggers': [{ trigger_uuid:'prod-trigger', branch_includes:['main'], branch_excludes:[], build_command:'', deploy_command:'npm run deploy:api:production', deleted_on:null }],
    '/sekret-backend/builds': [],
    '/sekret-backend-alpha/triggers': [],
  };
  process.env.CLOUDFLARE_ACCOUNT_ID = accountId;
  process.env.CLOUDFLARE_WORKERS_BUILDS_API_TOKEN = token;
  delete process.env.CLOUDFLARE_API_TOKEN;
  process.env.EVIDENCE_PATH = evidencePath;
  process.env.GITHUB_REF = 'refs/heads/main';
  process.env.GITHUB_SHA = '4444444444444444444444444444444444444444';
  const ok = (result) => ({ ok: true, status: 200, json: async () => ({ success: true, result }) });
  globalThis.fetch = async (url, options = {}) => {
    assert.equal(options.headers?.Authorization, 'Bearer ' + token);
    assert.equal(options.method || 'GET', 'GET');
    const text = String(url);
    if (text.endsWith('/user/tokens/verify')) return ok({ status:'active' });
    if (text.endsWith(`/accounts/${accountId}/workers/scripts`)) return ok(Object.entries(tags).map(([id, tag]) => ({ id, tag })));
    for (const [worker, tag] of Object.entries(tags)) {
      for (const list of ['triggers', 'builds']) {
        const fixturePath = '/' + worker + '/' + list;
        if (!text.endsWith(`/builds/workers/${tag}/${list}${list === 'builds' ? '?per_page=50' : ''}`) || !Object.hasOwn(lists, fixturePath)) continue;
        if (fixturePath === invalidPath) {
          if (omitResult) return { ok: true, status: 200, json: async () => ({ success: true }) };
          return ok(invalidResult);
        }
        return ok(lists[fixturePath]);
      }
    }
    throw new Error('Unexpected fixture request');
  };
  let thrown;
  try { await import(`${workerVerifierUrl.href}?collection-shape=${tempDir}`); } catch (error) { thrown = error; }
  finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  }
  try {
    const raw = await readFile(evidencePath, 'utf8');
    assert.equal(raw.includes(token), false);
    return { thrown, receipt: JSON.parse(raw) };
  } finally { await rm(tempDir, { recursive: true, force: true }); }
}

test('valid empty provider collections preserve disabled separate build connection and verified main-only backend', async () => {
  const { thrown, receipt } = await workerCollectionFixture();
  assert.equal(thrown, undefined);
  assert.equal(receipt.status, 'verified');
  assert.equal(receipt.workersAuthorityVerified, true);
  assert.equal(receipt.separateWorker.buildConnectionState, 'disabled');
  assert.equal(receipt.productionWorker.verifiedMainOnly, true);
});

for (const fixture of [
  { invalidPath:'/bip/triggers', invalidResult:null },
  { invalidPath:'/bip/triggers', omitResult:true },
  { invalidPath:'/bip/builds', invalidResult:{} },
  { invalidPath:'/sekret-backend/builds', invalidResult:[null] },
  { invalidPath:'/sekret-backend-alpha/triggers', invalidResult:{} },
]) {
  test('malformed provider collection fails closed: ' + JSON.stringify(fixture), async () => {
    const { thrown, receipt } = await workerCollectionFixture(fixture);
    assert.ok(thrown instanceof Error);
    assert.equal(receipt.status, 'blocked');
    assert.equal(receipt.workersAuthorityVerified, false);
    assert.equal(receipt.failure?.code, 'provider-collection-shape-invalid');
    assert.equal(receipt.failure?.providerStatus, 200);
    assert.equal(receipt.failure?.providerPath.includes('collection-shape-fixture'), false);
  });
}
