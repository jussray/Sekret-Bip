import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  buildCloudflareAccessBlockerEvidence,
  buildFrontendRuntimeBlockerEvidence,
  classifyEndpointProbe,
  collectProductionReleaseEndpointEvidence,
  probeJsonEndpoint,
} from '../scripts/probe-production-release-endpoints.mjs';

const workflow = readFileSync('.github/workflows/deploy-cloudflare.yml', 'utf8');
const productionConfig = readFileSync('playwright.production.config.ts', 'utf8');
const productionSmoke = readFileSync('e2e/production-smoke.spec.ts', 'utf8');
const releaseProbe = readFileSync('scripts/probe-production-release-endpoints.mjs', 'utf8');

function workflowStep(name) {
  const marker = `      - name: ${name}\n`;
  const start = workflow.indexOf(marker);
  assert.notEqual(start, -1, `missing production verification step: ${name}`);
  const next = workflow.indexOf('\n      - name:', start + marker.length);
  return workflow.slice(start, next === -1 ? workflow.length : next);
}

test('production verification runs after relevant main pushes', () => {
  assert.match(workflow, /push:\s*\n\s*branches: \[main\]/);
  assert.match(workflow, /EXPECTED_RELEASE_SHA: \$\{\{ inputs\.target_sha \|\| github\.sha \}\}/);
  assert.match(workflow, /verify-cloudflare-native-deploy\.mjs/);
  assert.match(workflow, /playwright test/);
  assert.match(workflow, /playwright\.production\.config\.ts/);
});

test('Attack 2000 observes independent production planes before long release convergence', () => {
  const supabaseRuntime = workflowStep('Verify exact Supabase runtime and schema contracts');
  const transport = workflowStep('Record safe frontend and backend transport evidence');
  const backend = workflowStep('Verify backend health');
  const chromium = workflowStep('Install Chromium');
  const browserObservation = workflowStep('Observe public production browser journeys independently');
  const cloudflareRelease = workflowStep('Wait for exact frontend and backend Worker checks plus release marker');
  const exactPlaywright = workflowStep('Verify exact deployed release identity with Playwright');

  for (const step of [supabaseRuntime, transport, backend, chromium]) {
    assert.match(step, /steps\.trusted_current_main\.outcome == 'success'/);
  }

  assert.doesNotMatch(backend, /steps\.cloudflare_release\.outcome/);
  assert.doesNotMatch(supabaseRuntime, /steps\.backend_health\.outcome/);
  assert.doesNotMatch(chromium, /steps\.release_transport\.outcome == 'success'/);
  assert.doesNotMatch(chromium, /steps\.supabase_health\.outcome/);

  assert.match(browserObservation, /steps\.chromium\.outcome == 'success'/);
  assert.doesNotMatch(browserObservation, /steps\.release_transport\.outcome == 'success'/);
  assert.doesNotMatch(
    browserObservation,
    /steps\.supabase_schema\.outcome|steps\.cloudflare_release\.outcome|steps\.backend_health\.outcome|steps\.supabase_health\.outcome/,
  );
  assert.match(browserObservation, /--grep-invert "production exposes the exact expected Pages and Worker release commit"/);

  const browserIndex = workflow.indexOf('      - name: Observe public production browser journeys independently');
  const convergenceIndex = workflow.indexOf('      - name: Wait for exact frontend and backend Worker checks plus release marker');
  assert.ok(browserIndex >= 0 && convergenceIndex > browserIndex, 'browser observation must run before the long release-convergence wait');

  assert.match(cloudflareRelease, /steps\.trusted_current_main\.outcome == 'success'/);
  assert.match(cloudflareRelease, /steps\.release_transport\.outcome == 'success'/);
  assert.doesNotMatch(cloudflareRelease, /steps\.supabase_schema\.outcome|steps\.production_browser_observation\.outcome/);

  assert.match(exactPlaywright, /steps\.chromium\.outcome == 'success'/);
  assert.match(exactPlaywright, /steps\.cloudflare_release\.outcome == 'success'/);
  assert.match(exactPlaywright, /run: >-\n\s+npx playwright test\n\s+--config=playwright\.production\.config\.ts\s*$/u);
  assert.doesNotMatch(exactPlaywright, /\s--grep(?:-invert)?\s/u);
  assert.match(productionConfig, /'production-smoke\.spec\.ts'/u);
  assert.ok(productionSmoke.includes("test('production exposes the exact expected Pages and Worker release commit'"));
});

test('security disclosure cannot run before release convergence', () => {
  const releaseTest = "test('production exposes the exact expected Pages and Worker release commit'";
  const firstTest = productionSmoke.indexOf("test(");
  assert.equal(firstTest, productionSmoke.indexOf(releaseTest), 'release identity test must own the disclosure proof');
  assert.equal((productionSmoke.match(/\.well-known\/security\.txt/g) ?? []).length, 1);
  assert.doesNotMatch(productionSmoke, /test\('public vulnerability disclosure/);
  const releaseStart = productionSmoke.indexOf(releaseTest);
  const releaseEnd = productionSmoke.indexOf("\ntest(", releaseStart + releaseTest.length);
  const releaseScope = productionSmoke.slice(releaseStart, releaseEnd < 0 ? undefined : releaseEnd);
  const identityIndex = releaseScope.indexOf('releaseSha: expectedReleaseSha');
  const disclosureIndex = releaseScope.indexOf("/.well-known/security.txt");
  assert.match(releaseScope, /\['https:\/\/sekretbip\.net', 'https:\/\/app\.sekretbip\.net'\]/);
  assert.ok(releaseScope.includes('Canonical: ${url}'), 'each directly serving URL must declare itself canonical');
  assert.match(releaseScope, /expect\(documents\[0\]\)\.toBe\(documents\[1\]\)/);
  assert.ok(identityIndex >= 0 && disclosureIndex > identityIndex, 'disclosure must run after the exact backend release proof');
  assert.match(workflowStep('Verify exact deployed release identity with Playwright'), /steps\.cloudflare_release\.outcome == 'success'/);
});

test('production release proof targets the application frontend and preserves backend authority', () => {
  assert.match(workflow, /PRODUCTION_BASE_URL: https:\/\/app\.sekretbip\.net/);
  assert.match(workflow, /FRONTEND_RELEASE_URL: https:\/\/app\.sekretbip\.net\/\.well-known\/sekret-release\.json/);
  assert.match(workflow, /BACKEND_HEALTH_URL: https:\/\/api\.sekretbip\.net\/health/);
  assert.doesNotMatch(workflow, /FRONTEND_RELEASE_URL: https:\/\/sekretbip\.net\//);
  assert.match(productionConfig, /https:\/\/app\.sekretbip\.net/);
});

test('production release transport evidence may inspect Access HTML but never retains response bodies', async () => {
  assert.match(workflow, /node scripts\/probe-production-release-endpoints\.mjs/);
  assert.match(workflow, /artifacts\/production-release-endpoint-probe\.json/);
  assert.match(releaseProbe, /status: response\.status/);
  assert.match(releaseProbe, /contentType/);
  assert.match(releaseProbe, /finalUrl/);
  assert.match(releaseProbe, /redirected: response\.redirected/);
  assert.match(releaseProbe, /jsonState/);
  assert.match(releaseProbe, /releaseSha/);
  assert.match(releaseProbe, /CLOUDFLARE_ACCESS_INTERCEPTED/);
  assert.match(releaseProbe, /FRONTEND_RUNTIME_MISMATCH/);
  assert.doesNotMatch(releaseProbe, /bodyText/);
  assert.doesNotMatch(releaseProbe, /set-cookie|authorization/i);

  const privateHtml = '<html><head><title>Sign in · Cloudflare Access</title></head><body>PRIVATE_SENTINEL /cdn-cgi/access/login</body></html>';
  const evidence = await probeJsonEndpoint('https://app.sekretbip.net/.well-known/sekret-release.json', {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      url: 'https://app.sekretbip.net/.well-known/sekret-release.json',
      redirected: false,
      headers: {get: () => 'text/html; charset=UTF-8'},
      clone: () => ({text: async () => privateHtml}),
      json: async () => {
        throw new SyntaxError('not json');
      },
    }),
  });

  assert.equal(evidence.classification, 'cloudflare-access-intercepted');
  assert.equal('responseBody' in evidence, false);
  assert.equal('bodyText' in evidence, false);
  assert.doesNotMatch(JSON.stringify(evidence), /PRIVATE_SENTINEL|<html>|cdn-cgi\/access\/login/);
});

test('release transport probe classifies non-OK responses without reading their bodies', async () => {
  let jsonCalled = false;
  const evidence = await probeJsonEndpoint('https://api.sekretbip.net/health', {
    fetchImpl: async () => ({
      ok: false,
      status: 403,
      url: 'https://api.sekretbip.net/health',
      redirected: false,
      headers: {get: (name) => name === 'content-type' ? 'text/html' : null},
      json: async () => {
        jsonCalled = true;
        return {};
      },
    }),
  });

  assert.equal(jsonCalled, false);
  assert.equal(evidence.status, 403);
  assert.equal(evidence.contentType, 'text/html');
  assert.equal(evidence.jsonState, 'skipped-non-ok');
  assert.equal(evidence.releaseSha, null);
  assert.equal(evidence.classification, 'http-error');
});

test('frontend 405 is classified as a deterministic wrong-runtime blocker without reading the body', async () => {
  let jsonCalled = false;
  const evidence = await probeJsonEndpoint('https://app.sekretbip.net/.well-known/sekret-release.json', {
    fetchImpl: async () => ({
      ok: false,
      status: 405,
      url: 'https://app.sekretbip.net/.well-known/sekret-release.json',
      redirected: false,
      headers: {get: () => 'application/json'},
      json: async () => {
        jsonCalled = true;
        return {error: 'must-not-be-read'};
      },
    }),
  });

  assert.equal(jsonCalled, false);
  assert.equal(evidence.status, 405);
  assert.equal(evidence.jsonState, 'skipped-non-ok');
  assert.equal(evidence.classification, 'method-not-allowed');
});

test('frontend runtime mismatch preserves healthy backend identity in a separate blocker receipt', async () => {
  const expectedSha = '582f123f0ccdf177158c6b5052e47ecafd640250';
  const fetchImpl = async (url) => {
    const hostname = new URL(url).hostname;
    if (hostname === 'app.sekretbip.net') {
      return {
        ok: false,
        status: 405,
        url: String(url),
        redirected: false,
        headers: {get: () => 'application/json'},
        json: async () => ({error: 'must-not-be-read'}),
      };
    }
    return {
      ok: true,
      status: 200,
      url: String(url),
      redirected: false,
      headers: {get: () => 'application/json'},
      json: async () => ({ok: true, releaseSha: expectedSha}),
    };
  };

  const evidence = await collectProductionReleaseEndpointEvidence({expectedSha, fetchImpl});
  assert.equal(evidence.version, 3);
  assert.equal(evidence.status, 'frontend-runtime-mismatch');
  assert.deepEqual(evidence.blockedByRuntime, ['frontend']);
  assert.deepEqual(evidence.blockedByChallenge, []);
  assert.equal(evidence.backend.releaseSha, expectedSha);

  const blocker = buildFrontendRuntimeBlockerEvidence(evidence);
  assert.equal(blocker.version, 5);
  assert.equal(blocker.readinessState, 'frontend-runtime-mismatch');
  assert.equal(blocker.commitSha, null);
  assert.equal(blocker.expectedSha, expectedSha);
  assert.equal(blocker.complete, false);
  assert.deepEqual(blocker.transportBlocker.blockedSurfaces, ['frontend']);
  assert.equal(blocker.transportBlocker.frontendStatus, 405);
  assert.equal(blocker.workerRuntime.releaseSha, expectedSha);
  assert.equal(blocker.workerRuntime.healthOk, true);
});


test('release transport probe retains only public identity fields from JSON', async () => {
  const evidence = await probeJsonEndpoint('https://api.sekretbip.net/health', {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      url: 'https://api.sekretbip.net/health',
      redirected: false,
      headers: {get: () => 'application/json'},
      json: async () => ({
        ok: true,
        releaseSha: '45800cacabc531968d7dcaaa5ec505a66ef68ad1',
        privateValue: 'must-not-be-retained',
      }),
    }),
  });

  assert.equal(evidence.status, 200);
  assert.equal(evidence.jsonState, 'ok');
  assert.equal(evidence.healthOk, true);
  assert.equal(evidence.releaseSha, '45800cacabc531968d7dcaaa5ec505a66ef68ad1');
  assert.equal(evidence.classification, 'ok');
  assert.equal('privateValue' in evidence, false);
});

test('Cloudflare Access redirects are classified as release blockers with redacted authority', async () => {
  const evidence = await probeJsonEndpoint('https://app.sekretbip.net/.well-known/sekret-release.json', {
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      url: 'https://mcgill-raylene.cloudflareaccess.com/cdn-cgi/access/login/app.sekretbip.net',
      redirected: true,
      headers: {get: () => 'text/html'},
      json: async () => {
        throw new SyntaxError('not json');
      },
    }),
  });

  assert.equal(evidence.classification, 'cloudflare-access-intercepted');
  assert.equal(classifyEndpointProbe(evidence), 'cloudflare-access-intercepted');
  assert.equal(evidence.finalUrl, 'https://cloudflareaccess.com/cdn-cgi/access/login/app.sekretbip.net');
});

test('production evidence identifies every surface intercepted by Cloudflare Access', async () => {
  const fetchImpl = async (url) => ({
    ok: true,
    status: 200,
    url: `https://mcgill-raylene.cloudflareaccess.com/cdn-cgi/access/login/${new URL(url).hostname}`,
    redirected: true,
    headers: {get: () => 'text/html'},
    json: async () => {
      throw new SyntaxError('not json');
    },
  });

  const evidence = await collectProductionReleaseEndpointEvidence({
    expectedSha: '8c7ae915bc5a85739c23022316b8e5c19da640d0',
    fetchImpl,
  });

  assert.equal(evidence.version, 3);
  assert.equal(evidence.status, 'cloudflare-access-intercepted');
  assert.deepEqual(evidence.blockedByAccess, ['frontend', 'backend']);
});

test('Access interception is promoted into the retained v5 blocker receipt evidence', () => {
  const expectedSha = '388cd65958cc6d80d9f0ef791a31b9737d325e89';
  const blocker = buildCloudflareAccessBlockerEvidence({
    expectedSha,
    status: 'cloudflare-access-intercepted',
    blockedByAccess: ['frontend', 'backend'],
    frontend: {classification: 'cloudflare-access-intercepted'},
    backend: {classification: 'cloudflare-access-intercepted'},
  });

  assert.equal(blocker.version, 5);
  assert.equal(blocker.commitSha, null);
  assert.equal(blocker.expectedSha, expectedSha);
  assert.equal(blocker.status, 'failed');
  assert.equal(blocker.complete, false);
  assert.equal(blocker.readinessState, 'cloudflare-access-intercepted');
  assert.equal(blocker.observerError, null);
  assert.deepEqual(blocker.transportBlocker.blockedSurfaces, ['frontend', 'backend']);
  assert.equal(blocker.transportBlocker.frontendClassification, 'cloudflare-access-intercepted');
  assert.equal(blocker.transportBlocker.backendClassification, 'cloudflare-access-intercepted');
  assert.deepEqual(blocker.checkSummary, {missing: [], pending: [], failed: [], unsuccessful: []});
});

test('production Playwright verifies both public variants and their Enter paths', () => {
  assert.match(productionConfig, /testMatch/);
  assert.match(productionSmoke, /web-welcome-hero-teen/);
  assert.match(productionSmoke, /web-welcome-hero-bip-jr/);
  assert.match(productionSmoke, /YOUR PEOPLE\. YOUR PEACE\./);
  assert.match(productionSmoke, /YOUR FAMILY\. YOUR SPACE\./);
  assert.match(productionSmoke, /Choose your age range/);
  assert.match(productionSmoke, /Select an age range to continue[^\n]*toBeDisabled/);
  assert.match(productionSmoke, /parent-welcome/);
  assert.match(productionSmoke, /Create my Parent account/);
  assert.match(productionSmoke, /I already have an account/);
  assert.doesNotMatch(productionSmoke, /parent-splash/);
  assert.doesNotMatch(productionSmoke, /enter your parent space/);
  assert.match(productionSmoke, /web-welcome-suhana/);
  assert.match(productionSmoke, /toHaveCount\(0\)/);
  assert.doesNotMatch(productionSmoke, /toHaveText\('Suhana'\)/);
});

test('release probe redacts URL userinfo, queries and fragments on success and failure', async () => {
  const raw = 'https://fixture-user:fixture-password@example.invalid/health?probe=fixture#fragment';
  const clean = 'https://example.invalid/health';
  const accessAuth = {configured:false,headers:{}};
  const success = await probeJsonEndpoint(raw, {accessAuth,fetchImpl: async () => ({
    ok:true,status:200,url:raw,redirected:false,
    headers:{get: () => 'application/json'},json: async () => ({ok:true}),
  })});
  assert.equal(success.requestedUrl, clean);
  assert.equal(success.finalUrl, clean);
  const failure = await probeJsonEndpoint(raw, {accessAuth,fetchImpl: async () => { throw new Error('synthetic failure'); }});
  assert.equal(failure.requestedUrl, clean);
  assert.equal(failure.finalUrl, null);
  assert.equal(failure.classification, 'fetch-error');
});

test('malformed frontend URL preserves independent backend observation', async () => {
  const expectedSha = 'a'.repeat(40);
  const calls = [];
  const evidence = await collectProductionReleaseEndpointEvidence({
    frontendReleaseUrl: 'not-a-url',
    backendHealthUrl: 'https://example.invalid/health',
    expectedSha,
    accessAuth: {configured: false, headers: {}},
    fetchImpl: async (url) => {
      calls.push(new URL(url).hostname);
      return {
        ok: true, status: 200, url: String(url), redirected: false,
        headers: {get: () => 'application/json'},
        json: async () => ({ok: true, releaseSha: expectedSha}),
      };
    },
  });
  assert.deepEqual(calls, ['example.invalid']);
  assert.equal(evidence.frontend.classification, 'fetch-error');
  assert.equal(evidence.frontend.requestedUrl, null);
  assert.equal(evidence.backend.releaseSha, expectedSha);
  assert.equal(evidence.backend.healthOk, true);
});


test('release probe uses a cryptographic cache-busting nonce without Math.random', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(new URL(url).searchParams.get('probe'));
    return new Response('{}', {status: 200, headers: {'content-type':'application/json'}});
  };
  for (let i=0;i<2;i++) {
    await probeJsonEndpoint('https://example.invalid/release', {fetchImpl,accessAuth:{headers:{}}});
  }
  assert.equal(seen.length,2);
  for (const nonce of seen) assert.match(nonce,/^\d+-[a-f0-9]{32}$/);
  assert.notEqual(seen[0],seen[1]);
  assert.doesNotMatch(releaseProbe,/Math\.random\s*\(/);
});

test('Cloud Thoughts and Comfort browser gates serve the exact export rather than Metro', () => {
  for (const gate of ['cloud-thoughts', 'comfort-mode']) {
    const steps = readFileSync(`.github/workflows/${gate}-gate.yml`, 'utf8');
    const build = steps.indexOf('npm run build:web');
    const test = steps.indexOf('BIP_PLAYWRIGHT_USE_WEB_EXPORT=1 npx playwright test');
    assert.ok(build >= 0 && test > build);
  }
  const config = readFileSync('playwright.config.ts', 'utf8');
  assert.match(config, /useExportedWeb[\s\S]+serve-playwright-web-export\.mjs/);
  assert.match(config, /reuseExistingServer: !useExportedWeb/);
});
