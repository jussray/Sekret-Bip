import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { auditAddedDiff } from '../scripts/audit-sauce-guard-logging.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const skill = 'founder-control-room/.agents/skills/sauce-guard/SKILL.md';

test('every active agent entry point binds founder Sauce Guard and current-you approval', () => {
  for (const path of ['AGENTS.md', 'AGENTS_FOUNDER_INTELLIGENCE.md', 'GLOBAL_AI.md', 'CLAUDE.md', 'CHATGPT.md', 'PERPLEXITY.md']) {
    const content = read(path);
    assert.ok(content.includes(skill), `${path} must reference canonical skill`);
    assert.ok(content.includes('Current You'), `${path} must preserve approval authority`);
    assert.ok(content.includes('provider readback'), `${path} must preserve publication proof`);
  }
});

test('CI runs Sauce Guard scanner over changed lines and holds errors', () => {
  const workflow = read('.github/workflows/repository-truth-gate.yml');
  assert.match(workflow, /scripts\/audit-sauce-guard-logging\.mjs --base=/);
  assert.match(workflow, /test\/sauce-guard-logging\.test\.mjs/);
  assert.doesNotMatch(workflow, /continue-on-error: true\s*\n\s*run: node scripts\/audit-sauce-guard-logging/);
});

test('fixed event log is allowed but arbitrary user, provider and secret content is blocked', () => {
  const mk = (line) => `diff --git a/scripts/example.mjs b/scripts/example.mjs\n+++ b/scripts/example.mjs\n@@ -1 +1 @@\n+${line}\n`;
  assert.equal(auditAddedDiff(mk("console.error('SAUCE_GUARD_REQUEST_FAILED');")).length, 0);
  for (const line of [
    'console.log(requestId);',
    'console.error(error.message);',
    'console.info(JSON.stringify(responseBody));',
    'logger.warn(userEmail);',
    'process.stderr.write(secretToken);',
    'console.log(`user=${userId}`);',
    'console.error(',
  ]) {
    assert.equal(auditAddedDiff(mk(line)).length, 1, line);
  }
});

test('rejects non-fixed literal logs; ignores unchanged and unrelated diffs', () => {
  const diff = "diff --git a/worker/auth.ts b/worker/auth.ts\n+++ b/worker/auth.ts\n@@ -11,2 +11,2 @@\n-console.log(userId);\n+console.log('request ok');\n";
  assert.equal(auditAddedDiff(diff).length, 1);
  const diffDocs = "diff --git a/docs/CHANGELOG.md b/docs/CHANGELOG.md\n+++ b/docs/CHANGELOG.md\n@@ -1 +1 @@\n+console.log(token)\n";
  assert.equal(auditAddedDiff(diffDocs).length, 0);
});

test('privileged scheduled deletion route prints only approved fixed event codes', () => {
  const source = read('scripts/sweep-account-deletions.mjs');
  for (const row of source.split('\n')) {
    if (/\bconsole\.(?:log|info|warn|error|debug)\s*\(/.test(row)) {
      assert.match(row, /console\.(?:log|error)\('SAUCE_GUARD_[A-Z0-9_]+'\)/);
    }
  }
  assert.doesNotMatch(source, /console\.[a-z]+\([^\n]*(?:requestId|result\.body|error\.message|response\.text)/);
});

test('guard inspects multiline calls, argument-only edits, and split method names', () => {
  for (const source of [
    'console\n  .log(privateUserId);',
    'console.log(\n  privateUserId\n);',
    'logger.error(\n  providerBody\n);',
  ]) {
    const lines = source.split('\n');
    const diff = '+++ b/scripts/proof.mjs\n@@ -1,0 +2,1 @@\n+' + lines[1] + '\n';
    const found = auditAddedDiff(diff, { 'scripts/proof.mjs': source });
    assert.equal(found.length, 1, source);
    assert.equal(JSON.stringify(found).includes('privateUserId'), false);
  }
});

test('guard permits harmless inline control-flow or trailing comments', () => {
  for (const source of [
    "if (!ok) console.error('SAUCE_GUARD_REQUEST_FAILED'); // opaque",
    "console.log(\n  'SAUCE_GUARD_REQUEST_FAILED'\n);",
  ]) {
    const diff = '+++ b/src/auth.ts\n@@ -1,0 +1,1 @@\n+' + source.split('\n')[0] + '\n';
    assert.deepEqual(auditAddedDiff(diff, { 'src/auth.ts': source }), []);
  }
});

test('guard scans executable plugin sources but ignores string literals and comments', () => {
  const path = 'plugins/proofmode/src/github-client.js';
  const diff = '+++ b/' + path + '\n@@ -1,0 +1,1 @@\n+console.error(providerBody);\n';
  assert.equal(auditAddedDiff(diff, { [path]: 'console.error(providerBody);' }).length, 1);
  assert.equal(auditAddedDiff('+++ b/scripts/test.mjs\n@@ -1,0 +1,1 @@\n+// console.log(secret)\n').length, 0);
});

test('rejects structured console object dumps and computed dynamic log calls', () => {
  const file = 'src/privacy-check.ts';
  for (const source of [
    'console.dir(providerResponse);',
    'console.table(customerRecords);',
    "console['dir'](providerResponse);",
    "console['table'](customerRecords);",
    'console.trace(error);',
    'console.assert(ok, privateUserId);',
    'console.count(privateUserId);',
    "logger['warn'](customerEmail);",
    'console.dir("SAFE_EVENT");',
  ]) {
    const diff = '+++ b/' + file + '\n@@ -1,0 +1,1 @@\n+' + source + '\n';
    assert.equal(auditAddedDiff(diff, { [file]: source }).length, 1, source);
  }
  for (const source of [
    "console.log('SAUCE_GUARD_EVENT_OK');",
    "console['error']('SAUCE_GUARD_EVENT_FAILED');",
  ]) {
    const diff = '+++ b/' + file + '\n@@ -1,0 +1,1 @@\n+' + source + '\n';
    assert.equal(auditAddedDiff(diff, { [file]: source }).length, 0, source);
  }
});

test('runtime UI error paths emit fixed event codes without raw private details', () => {
  for (const [file, expected, leaked] of [
    ['app/index.tsx', 'FRONT_DOOR_FOUNDER_LOOKUP_FAILED', /console\.warn\('Founder-status lookup failed during front-door routing',\s*error\)/],
    ['app/(teen)/calm/breathe.tsx', 'BREATHE_REMINDER_SCHEDULE_FAILED', /console\.warn\('Failed to schedule breathing reminder',\s*error\)/],
    ['components/SafeAsset.tsx', 'BIP_ASSET_LOAD_FAILED', /console\.warn\(`\[SafeAsset\]/],
  ]) {
    const source = read(file);
    assert.ok(source.includes(`console.warn('${expected}')`), `${file}: fixed event`);
    assert.doesNotMatch(source, leaked, `${file}: no raw source details in log`);
  }
});

test('email routing operational events use fixed stdout codes without deployment identifiers', () => {
  const source = read('scripts/reconcile-cloudflare-email-routing.mjs');
  for (const event of ['ROUTE_CREATED', 'ROUTE_OK', 'ROUTE_REPAIRED', 'EMAIL_ROUTING_DNS_OK', 'EMAIL_ROUTING_DNS_ENABLED', 'EMAIL_ROUTING_RECONCILED']) {
    assert.match(source, new RegExp("process\\.stdout\\.write\\(\\s*'" + event + "'\\s*\\)"));
  }
  assert.doesNotMatch(source, /ROUTE_(?:CREATED|OK|REPAIRED)[^'\n]*\$\{/);
  assert.doesNotMatch(source, /EMAIL_ROUTING_RECONCILED[^'\n]*\$\{/);
});

test('safety scan logs fixed event codes without alert severity or provider details', () => {
  const source = read('supabase/functions/safety-scan/index.ts');
  assert.match(source, /console\.log\('SAFETY_SCAN_PARENT_NOTIFY_QUEUED'\)/);
  assert.match(source, /console\.error\('SAFETY_SCAN_ALERT_INSERT_FAILED'\)/);
  assert.doesNotMatch(source, /console\.log\(\`\[safety-scan\][^\`]*\$\{severity\}/);
  assert.doesNotMatch(source, /console\.error\('\[safety-scan\] public-source alert insert failed'\)/);
});

test('production schema witness emits fixed event codes, keeping proof data out of CI logs', () => {
  const file = 'scripts/verify-supabase-production-schema.mjs';
  const source = read(file);
  const lines = source.split('\n');
  const fullSourceDiff = '+++ b/' + file + '\n@@ -0,0 +1,' + lines.length + ' @@\n'
    + lines.map(line => '+' + line).join('\n');
  assert.deepEqual(auditAddedDiff(fullSourceDiff, { [file]: source }), []);
  assert.match(source, /console\.log\('SUPABASE_PRODUCTION_SCHEMA_VERIFY_PASSED'\)/);
  assert.match(source, /console\.error\('SUPABASE_PRODUCTION_SCHEMA_VERIFY_FAILED'\)/);
});


test('environment validation emits only fixed event codes without exposing configuration details', () => {
  const file = 'src/utils/env.ts';
  const source = read(file);
  const lines = source.split('\n');
  const diff = '+++ b/' + file + '\n@@ -0,0 +1,' + lines.length + ' @@\n' + lines.map(line => '+' + line).join('\n');
  assert.deepEqual(auditAddedDiff(diff, { [file]: source }), []);
  for (const event of ["BIP_ENV_SUPABASE_URL_MISSING","BIP_ENV_SUPABASE_KEY_MISSING","BIP_ENV_BACKEND_URL_MISSING","BIP_ENV_SERVER_SECRET_PRESENT","BIP_ENV_CONFIGURED"]) {
    assert.ok(source.includes("'" + event + "'"));
  }
  assert.match(source, /if \(runtimeEnv\[key\]\)/);
});
