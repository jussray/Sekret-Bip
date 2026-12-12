import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  EMAIL_ALIASES,
  buildWorkerRule,
  configFromEnv,
  findDuplicateSupportedRules,
  main,
  maskEmail,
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
