import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  EMAIL_ALIASES,
  buildWorkerRule,
  buildSafeEmailRoutingReceipt,
  configFromEnv,
  findDuplicateSupportedRules,
  main,
  maskEmail,
  reconcileCloudflareEmailRouting,
} from '../scripts/reconcile-cloudflare-email-routing.mjs';

const REQUIRED_ALIASES = [
  'hello',
  'founder',
  'partnerships',
  'support',
  'parents',
  'safety',
  'privacy',
  'legal',
  'security',
];

test('Cloudflare email control plane preserves the canonical alias set', () => {
  assert.deepEqual(EMAIL_ALIASES, REQUIRED_ALIASES);

  const router = fs.readFileSync(new URL('../worker/email-router.ts', import.meta.url), 'utf8');
  for (const alias of REQUIRED_ALIASES) {
    assert.match(router, new RegExp(`\\b${alias}:`));
  }
});

test('Cloudflare email rules target the canonical production Worker', () => {
  const config = configFromEnv({});
  const rule = buildWorkerRule('founder', config);

  assert.equal(config.zoneName, 'sekretbip.net');
  assert.equal(config.workerName, 'sekret-backend');
  assert.equal(config.destinationEmail, 'sekretbip@gmail.com');
  assert.deepEqual(rule.matchers, [
    { type: 'literal', field: 'to', value: 'founder@sekretbip.net' },
  ]);
  assert.deepEqual(rule.actions, [{ type: 'worker', value: ['sekret-backend'] }]);
  assert.equal(rule.enabled, true);
});

test('duplicate supported aliases are detected before reconciliation', () => {
  const config = configFromEnv({});
  const rules = [
    { id: 'one', matchers: [{ type: 'literal', field: 'to', value: 'founder@sekretbip.net' }] },
    { id: 'two', matchers: [{ type: 'literal', field: 'to', value: 'founder@sekretbip.net' }] },
    { id: 'other', matchers: [{ type: 'literal', field: 'to', value: 'random@sekretbip.net' }] },
  ];

  assert.deepEqual(findDuplicateSupportedRules(rules, config), [
    { address: 'founder@sekretbip.net', ids: ['one', 'two'] },
  ]);
});

test('email routing workflow is manual, secrets-backed, token-type-aware, and retains apply evidence', () => {
  const workflow = fs.readFileSync(
    new URL('../.github/workflows/cloudflare-email-routing.yml', import.meta.url),
    'utf8',
  );
  const reconciler = fs.readFileSync(
    new URL('../scripts/reconcile-cloudflare-email-routing.mjs', import.meta.url),
    'utf8',
  );

  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s*push:/m);
  assert.doesNotMatch(workflow, /^\s*schedule:/m);
  assert.match(workflow, /cloudflare-email-routing-production/);
  assert.match(workflow, /cloudflare-email-routing-noop-\{0\}/);
  assert.match(workflow, /github\.run_id/);
  assert.match(workflow, /github\.event\.issue\.number == 1066/);
  assert.match(workflow, /github\.event\.comment\.user\.login == github\.repository_owner/);
  assert.match(workflow, /github\.event\.comment\.body == '\/apply-resend-dns'/);
  assert.match(workflow, /secrets\.CLOUDFLARE_API_TOKEN/);
  assert.match(workflow, /secrets\.CLOUDFLARE_ZONE_ID/);
  assert.match(workflow, /secrets\.CLOUDFLARE_ACCOUNT_ID/);
  assert.doesNotMatch(workflow, /vars\.CLOUDFLARE_ZONE_ID/);
  assert.doesNotMatch(workflow, /vars\.CLOUDFLARE_ACCOUNT_ID/);
  assert.doesNotMatch(workflow, /test -n "\$CLOUDFLARE_ZONE_ID"/);
  assert.doesNotMatch(workflow, /test -n "\$CLOUDFLARE_ACCOUNT_ID"/);
  assert.doesNotMatch(workflow, /\/user\/tokens\/verify/);
  assert.match(workflow, /normalizeCloudflareTokenTransport/);
  assert.match(workflow, /scripts\/run-with-normalized-cloudflare-token\.mjs/);
  assert.match(workflow, /BLOCKED_CLOUDFLARE_TOKEN_TRANSPORT/);
  assert.match(workflow, /CLOUDFLARE_EMAIL_TOKEN_TRANSPORT_INVALID_RETAINING_RECEIPT/);
  assert.match(workflow, /cloudflare-resend-dns-evidence\.json/);
  assert.match(workflow, /phase:\s*'preflight-failed-before-mutation'/);
  assert.match(workflow, /mutationState:\s*'not-reachable'/);
  assert.match(workflow, /actions\/upload-artifact@v4/);
  assert.match(workflow, /retention-days:\s*30/);
  assert.match(workflow, /artifacts\/cloudflare-email-routing-pre-apply-evidence\.json/);

  const normalizedRunner = 'node scripts/run-with-normalized-cloudflare-token.mjs';
  assert.match(
    workflow,
    new RegExp(`${normalizedRunner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} scripts/reconcile-cloudflare-email-routing\\.mjs --apply`),
  );
  assert.match(
    workflow,
    new RegExp(`${normalizedRunner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} scripts/reconcile-cloudflare-resend-dns\\.mjs --apply`),
  );
  assert.doesNotMatch(workflow, /run:\s*node scripts\/reconcile-cloudflare-email-routing\.mjs --apply/);
  assert.doesNotMatch(workflow, /run:\s*node scripts\/reconcile-cloudflare-resend-dns\.mjs --apply/);

  assert.match(workflow, /normalizeCloudflareTokenTransport/);
  assert.match(workflow, /BLOCKED_CLOUDFLARE_TOKEN_TRANSPORT/);
  assert.match(workflow, /phase:\s*'preflight-failed-before-mutation'/);
  assert.match(workflow, /mutationState:\s*'not-reachable'/);
  assert.match(workflow, /CLOUDFLARE_EMAIL_TOKEN_TRANSPORT_INVALID_RETAINING_RECEIPT/);
  assert.match(workflow, /artifacts\/cloudflare-resend-dns-evidence\.json/);

  assert.match(reconciler, /\/user\/tokens\/verify/);
  assert.match(reconciler, /\/accounts\/\$\{config\.accountId\}\/tokens\/verify/);
  assert.match(reconciler, /CLOUDFLARE_API_TOKEN_ACTIVE/);
  assert.doesNotMatch(reconciler, /CLOUDFLARE_API_TOKEN_ACTIVE verifier=/);
  assert.doesNotMatch(reconciler, /const verifier = path\.startsWith/);
  assert.match(reconciler, /CLOUDFLARE_API_TOKEN_INVALID_OR_UNSCOPED/);
  assert.match(reconciler, /\/zones\/\$\{config\.zoneId\}/);
  const verifyIndex = reconciler.indexOf('await verifyToken(config);');
  const discoverIndex = reconciler.indexOf('await discoverZone(config);');
  assert.ok(verifyIndex >= 0 && discoverIndex >= 0 && verifyIndex < discoverIndex);

  assert.match(reconciler, /\/email\/routing\/dns/);
  assert.match(reconciler, /\/email\/routing\/rules\/catch_all/);
  assert.match(reconciler, /DUPLICATE_SUPPORTED_ROUTES/);
  assert.match(reconciler, /CATCH_ALL_ENABLED/);
  assert.match(reconciler, /cloudflare-email-routing-evidence\.json/);
  assert.match(reconciler, /CLOUDFLARE_EMAIL_ROUTING_PLAN/);
  assert.match(reconciler, /assertCatchAllSafe\(preCatchAll\)/);
  assert.match(reconciler, /assertCatchAllSafe\(finalCatchAll\)/);
  assert.doesNotMatch(reconciler, /method:\s*['"]DELETE['"]/);
});

test('Cloudflare email routing emits only fixed plan status, never destination data', async () => {
  assert.equal(maskEmail('private.founder@example.com'), 'p***@example.com');
  assert.equal(maskEmail(''), '[redacted]');
  assert.equal(maskEmail('not-an-email'), '[redacted]');

  let output = '';
  const originalWrite = process.stdout.write;
  process.stdout.write = ((chunk) => {
    output += String(chunk);
    return true;
  });
  try {
    await main([], { BIP_EMAIL_DESTINATION: 'private.founder@example.com' });
  } finally {
    process.stdout.write = originalWrite;
  }
  assert.equal(output, 'CLOUDFLARE_EMAIL_ROUTING_PLAN');
  assert.equal(output.includes('private.founder@example.com'), false);
  assert.equal(output.includes('p***@example.com'), false);
});

test('live apply preserves a different apex mail receiver and refuses incomplete DNS readback', async () => {
  const config = { ...configFromEnv({ CLOUDFLARE_API_TOKEN: 'synthetic' }), zoneId: 'zone-1', accountId: 'account-1' };
  const foreign = { name: config.zoneName, type: 'MX', content: 'mail.other-provider.example.', priority: 10 };
  for (const [rows, count, failure] of [
    [[foreign], 1, /EMAIL_ROUTING_FOREIGN_APEX_MX/],
    [[], 1, /EMAIL_ROUTING_APEX_MX_UNVERIFIED/],
  ]) {
    const calls = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (url, options) => {
      const p = new URL(url);
      calls.push([options.method, p.pathname]);
      assert.equal(options.method, 'GET', 'a blocked receiving provider must never reach a mutation');
      if (p.pathname.endsWith('/user/tokens/verify')) return Response.json({ success: true, result: { status: 'active' } });
      if (p.pathname.endsWith('/zones/zone-1')) return Response.json({ success: true, result: { id: 'zone-1', name: config.zoneName, account: { id: 'account-1' } } });
      if (p.pathname.endsWith('/dns_records')) {
        assert.equal(p.searchParams.get('type'), 'MX');
        assert.equal(p.searchParams.get('name'), config.zoneName);
        return Response.json({ success: true, result: rows, result_info: { total_count: count } });
      }
      throw new Error('unexpected provider step before safe MX preflight: ' + p.pathname);
    };
    try {
      await assert.rejects(reconcileCloudflareEmailRouting(config), failure);
    } finally {
      globalThis.fetch = original;
    }
    assert.ok(calls.some(([, path]) => path.endsWith('/dns_records')));
  }
});

test('uses provider routing status and does not re-enable already-ready DNS', async () => {
  const config = { ...configFromEnv({ CLOUDFLARE_API_TOKEN: 'synthetic' }), zoneId: 'zone-1', accountId: 'account-1' };
  const original = globalThis.fetch;
  const goodMX = { name: config.zoneName, type: 'MX', content: 'Route1.mx.cloudflare.net.', priority: 59 };
  const routes = EMAIL_ALIASES.map(alias => buildWorkerRule(alias, config));
  const calls = [];
  globalThis.fetch = async (url, options) => {
    const p = new URL(url);
    calls.push([options.method, p.pathname]);
    assert.equal(options.method, 'GET');
    const read = result => Response.json({ success: true, result });
    if (p.pathname.endsWith('/user/tokens/verify')) return read({ status: 'active' });
    if (p.pathname.endsWith('/zones/zone-1')) return read({ id: 'zone-1', name: config.zoneName, account: { id: 'account-1' } });
    if (p.pathname.endsWith('/dns_records')) return Response.json({ success: true, result: [goodMX], result_info: { total_count: 1 } });
    if (p.pathname.endsWith('/email/routing')) return read({ enabled: true, status: 'ready' });
    if (p.pathname.endsWith('/email/routing/addresses')) return read([{ email: config.destinationEmail, verified: '2026-12-13T06:00:00Z' }]);
    if (p.pathname.endsWith('/email/routing/rules/catch_all')) return read({ enabled: false });
    if (p.pathname.endsWith('/email/routing/rules')) return read(routes);
    throw new Error('unexpected provider endpoint: ' + p.pathname);
  };
  try {
    await reconcileCloudflareEmailRouting(config);
  } finally {
    globalThis.fetch = original;
  }
  assert.ok(calls.some(([, path]) => path.endsWith('/email/routing')));
  assert.ok(calls.every(([, path]) => !path.endsWith('/email/routing/dns')));
  const pre = JSON.parse(fs.readFileSync('artifacts/cloudflare-email-routing-pre-apply-evidence.json', 'utf8'));
  const post = JSON.parse(fs.readFileSync('artifacts/cloudflare-email-routing-evidence.json', 'utf8'));
  assert.equal(pre.phase, 'pre-apply');
  assert.equal(post.phase, 'post-apply');
  assert.deepEqual(pre.catchAll, { enabled: false });
  assert.deepEqual(post.catchAll, { enabled: false });
});

test('catch-all safety rejects absent or malformed provider state before reconciliation and on readback', async () => {
  const config = { ...configFromEnv({ CLOUDFLARE_API_TOKEN: 'synthetic' }), zoneId: 'zone-1', accountId: 'account-1' };
  const original = globalThis.fetch;
  const routes = EMAIL_ALIASES.map(alias => buildWorkerRule(alias, config));
  const goodMX = { name: config.zoneName, type: 'MX', content: 'route1.mx.cloudflare.net.', priority: 59 };
  for (const bad of [null, {}, { enabled: 'false' }, { enabled: 0 }, { enabled: true }]) {
    for (const invalidRead of [1, 2]) {
      let catchAllReads = 0;
      let readinessReads = 0;
      globalThis.fetch = async (url, options) => {
        const p = new URL(url);
        assert.equal(options.method, 'GET', 'ready synthetic inventory must never require mutation');
        const read = result => Response.json({ success: true, result });
        if (p.pathname.endsWith('/user/tokens/verify')) return read({ status: 'active' });
        if (p.pathname.endsWith('/zones/zone-1')) return read({ id: 'zone-1', name: config.zoneName, account: { id: 'account-1' } });
        if (p.pathname.endsWith('/dns_records')) return Response.json({ success: true, result: [goodMX], result_info: { total_count: 1 } });
        if (p.pathname.endsWith('/email/routing')) { readinessReads++; return read({ enabled: true, status: 'ready' }); }
        if (p.pathname.endsWith('/email/routing/addresses')) return read([{ email: config.destinationEmail, verified: '2026-12-13T06:00:00Z' }]);
        if (p.pathname.endsWith('/email/routing/rules/catch_all')) {
          catchAllReads++;
          return read(catchAllReads === invalidRead ? bad : { enabled: false });
        }
        if (p.pathname.endsWith('/email/routing/rules')) return read(routes);
        throw new Error('Unexpected synthetic provider endpoint');
      };
      try {
        await assert.rejects(reconcileCloudflareEmailRouting(config), bad?.enabled === true ? /CATCH_ALL_ENABLED/ : /CATCH_ALL_UNVERIFIED/);
      } finally {
        globalThis.fetch = original;
      }
      assert.equal(catchAllReads, invalidRead);
      if (invalidRead === 1) assert.equal(readinessReads, 1, 'invalid preflight cannot enter apply phase');
    }
  }
});

test('catch-all receipt preserves unknown state rather than asserting disabled', () => {
  const config = configFromEnv({});
  for (const catchAll of [null, {}, { enabled: 'false' }, { enabled: 0 }]) {
    assert.equal(buildSafeEmailRoutingReceipt({ config, phase: 'pre-apply', catchAll }).catchAll, null);
  }
  assert.deepEqual(buildSafeEmailRoutingReceipt({ config, phase: 'pre-apply', catchAll: { enabled: false } }).catchAll, { enabled: false });
  assert.deepEqual(buildSafeEmailRoutingReceipt({ config, phase: 'pre-apply', catchAll: { enabled: true } }).catchAll, { enabled: true });
});

test('destination receipts distinguish provider timestamps from malformed verification values', () => {
  const config = configFromEnv({});
  for (const [verified, expected] of [
    ['2026-12-13T06:00:00Z', true],
    ['2026-12-13T06:00:00.123+00:00', true],
    [null, false], [true, false], ['false', false], ['2026-12-13', false],
    ['not-a-time', false], [{}, false],
  ]) {
    const receipt = buildSafeEmailRoutingReceipt({ config, phase: 'pre-apply', destination: { verified } });
    assert.deepEqual(receipt.destination, { configured: true, verified: expected });
  }
});

test('final provider DNS or destination drift prevents a successful reconciliation receipt', async () => {
  const config = { ...configFromEnv({ CLOUDFLARE_API_TOKEN: 'synthetic' }), zoneId: 'zone-1', accountId: 'account-1' };
  const original = globalThis.fetch;
  const routes = EMAIL_ALIASES.map(alias => buildWorkerRule(alias, config));
  const goodMX = { name: config.zoneName, type: 'MX', content: 'route1.mx.cloudflare.net.', priority: 59 };
  for (const drift of ['dns', 'destination']) {
    let dnsReads = 0;
    let destinationReads = 0;
    globalThis.fetch = async (url, options) => {
      const p = new URL(url);
      assert.equal(options.method, 'GET');
      const read = result => Response.json({ success: true, result });
      if (p.pathname.endsWith('/user/tokens/verify')) return read({ status: 'active' });
      if (p.pathname.endsWith('/zones/zone-1')) return read({ id: 'zone-1', name: config.zoneName, account: { id: 'account-1' } });
      if (p.pathname.endsWith('/dns_records')) return Response.json({ success: true, result: [goodMX], result_info: { total_count: 1 } });
      if (p.pathname.endsWith('/email/routing')) {
        dnsReads++;
        return read({ enabled: !(drift === 'dns' && dnsReads === 3), status: 'ready' });
      }
      if (p.pathname.endsWith('/email/routing/addresses')) {
        destinationReads++;
        return read([{ email: config.destinationEmail, verified: drift === 'destination' && destinationReads === 3 ? null : '2026-12-13T06:00:00Z' }]);
      }
      if (p.pathname.endsWith('/email/routing/rules/catch_all')) return read({ enabled: false });
      if (p.pathname.endsWith('/email/routing/rules')) return read(routes);
      throw new Error('Unexpected synthetic provider endpoint');
    };
    try {
      await assert.rejects(reconcileCloudflareEmailRouting(config), drift === 'dns' ? /EMAIL_ROUTING_DNS_NOT_READY/ : /DESTINATION_VERIFICATION_REQUIRED/);
    } finally {
      globalThis.fetch = original;
    }
    assert.equal(dnsReads, 3);
    assert.equal(destinationReads, 3);
    const post = JSON.parse(fs.readFileSync('artifacts/cloudflare-email-routing-evidence.json', 'utf8'));
    assert.equal(post.phase, 'post-apply');
    if (drift === 'dns') assert.equal(post.routingDns.enabled, false);
    else assert.equal(post.destination.verified, false);
  }
});

test('token preflight distinguishes missing and malformed credentials without overwriting provider evidence', async () => {
  const workflow = fs.readFileSync(new URL('../.github/workflows/cloudflare-email-routing.yml', import.meta.url), 'utf8');
  const start = workflow.indexOf('      - name: Retain Cloudflare token preflight failure receipt');
  assert.ok(start >= 0);
  const step = workflow.slice(start).split("          node --input-type=module - <<'NODE'\n")[1].split('\n          NODE')[0];
  const normalizer = new URL('../scripts/run-with-normalized-cloudflare-token.mjs', import.meta.url);
  const { spawnSync } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const body = step.split('\n').map(line => line.replace(/^ {10}/, '')).join('\n')
    .replace("'./scripts/run-with-normalized-cloudflare-token.mjs'", JSON.stringify(normalizer.href));
  const dir = fs.mkdtempSync(join(tmpdir(), 'bip-email-preflight-'));
  const original = join(dir, 'artifacts/cloudflare-resend-dns-evidence.json');
  const receipt = join(dir, 'artifacts/cloudflare-email-token-preflight-evidence.json');
  try {
    fs.mkdirSync(join(dir, 'artifacts'));
    fs.writeFileSync(original, 'existing provider evidence');
    for (const [source, expected] of [
      ['', 'BLOCKED_CLOUDFLARE_TOKEN_MISSING'],
      ['sample-' + String.fromCodePoint(0x2603), 'BLOCKED_CLOUDFLARE_TOKEN_TRANSPORT'],
      ['sample-ascii', null],
    ]) {
      if (fs.existsSync(receipt)) fs.unlinkSync(receipt);
      const result = spawnSync(process.execPath, ['--input-type=module', '-e', body], {
        cwd: dir, env: { ...process.env, CLOUDFLARE_API_TOKEN: source }, encoding: 'utf8',
      });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(fs.readFileSync(original, 'utf8'), 'existing provider evidence');
      if (!expected) { assert.equal(fs.existsSync(receipt), false); continue; }
      const raw = fs.readFileSync(receipt, 'utf8');
      const evidence = JSON.parse(raw);
      assert.equal(evidence.classification, expected);
      assert.equal(evidence.mutationState, 'not-reachable');
      assert.equal(evidence.tokenConfigured, Boolean(source));
      assert.deepEqual(evidence.records, []);
      if (source) assert.equal(raw.includes(source), false);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.match(workflow, /artifacts\/cloudflare-email-token-preflight-evidence\.json/);
  assert.match(workflow, /if-no-files-found: error/);
});

test('typed token preflight never overwrites provider reconciliation evidence', () => {
  const workflow = fs.readFileSync(
    new URL('../.github/workflows/cloudflare-email-routing.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(workflow, /Retain invalid Cloudflare token transport receipt/);
  assert.match(workflow, /writeFile\('artifacts\/cloudflare-email-token-preflight-evidence\.json'/);
  assert.doesNotMatch(workflow, /writeFile\('artifacts\/cloudflare-resend-dns-evidence\.json'/);
});
