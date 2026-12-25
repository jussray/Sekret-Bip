import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { stripTypeScriptTypes } from 'node:module';
import vm from 'node:vm';
import { createServer } from 'node:http';

const server = fs.readFileSync('scripts/control-room-server.mjs', 'utf8');
const agent = fs.readFileSync('scripts/control-room-agent.mjs', 'utf8');
const client = fs.readFileSync('src/services/controlRoomLocalAgent.ts', 'utf8');
const frontend = fs.readFileSync('scripts/control-room-verify-frontend.mjs', 'utf8');

test('loopback server is token gated and command allowlisted', () => {
  assert.match(server, /const host = '127\.0\.0\.1'/);
  assert.match(server, /token\.length < 32/);
  assert.match(server, /allowedMissions = new Set/);
  assert.match(server, /mission_not_allowed/);
  assert.match(server, /mission_already_running/);
  assert.doesNotMatch(server, /spawn\([^\n]*req\./);
  assert.doesNotMatch(server, /new RegExp\([^\n]*authorization/i);
  assert.match(agent, /Unknown or disallowed mission/);
  assert.match(client, /FounderOperatorPlan/);
  assert.match(server, /founder-operator\/plans/);
  assert.doesNotMatch(server, /spawn\([^\n]*plan/);
});

test('timeout targets the complete process tree and retains the lock until it stops', () => {
  assert.match(server, /detached: process\.platform !== 'win32'/);
  assert.match(server, /process\.kill\(-child\.pid, signal\)/);
  assert.match(server, /processTreeAlive/);
  assert.match(server, /finishWhenTreeStops/);
  assert.match(server, /SIGTERM/);
  assert.match(server, /SIGKILL/);
  assert.match(server, /activeMission = null/);
});

test('frontend verification uses a timestamped artifact directory without overriding reporters', () => {
  assert.match(frontend, /PLAYWRIGHT_ARTIFACT_DIR/);
  assert.match(frontend, /reports', 'control-room', 'playwright'/);
  assert.match(frontend, /\['playwright', 'test'\]/);
  assert.doesNotMatch(frontend, /--reporter=/);
  assert.match(frontend, /results\.json/);
  assert.match(frontend, /non-browser-fallback/);
  assert.match(frontend, /must not be described as browser/);
});
const controlRoomLegacyMigration = fs.readFileSync('supabase/migrations/20260701_control_room_normalization.sql', 'utf8');
const controlRoomProfileFoundation = fs.readFileSync('supabase/migrations/20260701000000_founder_audit_foundation.sql', 'utf8');
const controlRoomIssueFoundation = fs.readFileSync('supabase/migrations/20260701010000_control_room_issues_foundation.sql', 'utf8');

test('legacy control-room normalization declares clean-replay prerequisites before its founder helper', () => {
  const helperIndex = controlRoomLegacyMigration.indexOf('create or replace function public.is_founder()');
  for (const table of ['app_profiles', 'audit_events', 'control_room_issues']) {
    const tableIndex = controlRoomLegacyMigration.indexOf(`create table if not exists public.${table}`);
    assert.ok(tableIndex >= 0 && tableIndex < helperIndex, `${table} must exist before is_founder()`);
  }
  assert.match(controlRoomLegacyMigration, /can_view_audits boolean not null default false/);
  assert.match(controlRoomLegacyMigration, /event_type text not null/);
  assert.match(controlRoomLegacyMigration, /updated_at timestamptz not null default now\(\)/);
  assert.match(controlRoomProfileFoundation, /create table if not exists public\.app_profiles/);
  assert.match(controlRoomIssueFoundation, /create table if not exists public\.control_room_issues/);
});
// Execute the actual TS client with isolated browser/env fixtures; no external traffic.
function localAgentFixture({ url, origin = 'http://localhost:8081', dev = true, browser = true, respond } = {}) {
  const calls = [];
  const fetch = async (address, init) => {
    calls.push({ address, init });
    return respond ? respond(address, init) : new Response(JSON.stringify({ ok: true, mode: 'loopback-only', latestRun: null }));
  };
  const context = {
    process: { env: {
      EXPO_PUBLIC_CONTROL_ROOM_LOCAL_AGENT_URL: url,
      EXPO_PUBLIC_CONTROL_ROOM_LOCAL_TOKEN: 'synthetic-local-token-'.padEnd(32, 'x'),
    } },
    __DEV__: dev, fetch, AbortController, setTimeout, clearTimeout,
    ...(browser ? { document: {}, window: { location: { origin }, fetch } } : {}),
  };
  const js = stripTypeScriptTypes(client).replace(/export async function/g, 'async function');
  const api = vm.runInNewContext(js + '\n({ getLocalControlRoomAgentHealth, runLocalControlRoomMission, persistFounderOperatorPlan })', context);
  return { api, calls };
}

test('local mission client rejects noncanonical, remote, credentialed and native destinations before any request', async () => {
  const unsafe = [
    'http://example.invalid:4317', 'https://127.0.0.1:4317', 'http://10.0.2.2:4317',
    'http://127.1:4317', 'http://2130706433:4317', 'http://0x7f000001:4317',
    'http://127.0.0.1.example.invalid:4317', 'http://127.0.0.1:4317@evil.invalid:4317',
    'http://user:pass@localhost:4317', 'http://localhost:4317/path', 'http://localhost:4317?x=1',
    'http://localhost:4317#fragment', 'http://localhost:04317', 'http://localhost:0',
    'http://localhost:65536', 'http://localhost:80', 'http://localhost:4317/../',
    ' http://localhost:4317', 'http://localhost:4317\\evil', 'http://[::1]:4317',
    'http://%6cocalhost:4317', 'http://localhost.:4317', 'http://localhost',
    'http://localhost:4317\n', 'http://localhost:4317\t',
  ];
  for (const url of unsafe) {
    const { api, calls } = localAgentFixture({ url });
    await assert.rejects(api.getLocalControlRoomAgentHealth(), /local_agent_not_started/);
    await assert.rejects(api.persistFounderOperatorPlan({ schemaVersion: 1, id: 'synthetic-plan', evidenceLevel: 'plan-only' }), /local_agent_not_started/);
    assert.equal(calls.length, 0, url);
  }
  for (const options of [{ browser: false }, { dev: false }, { origin: 'http://example.invalid:8081' }]) {
    const { api, calls } = localAgentFixture(options);
    await assert.rejects(api.getLocalControlRoomAgentHealth(), /local_agent_not_started/);
    assert.equal(calls.length, 0);
  }
});

test('canonical browser loopback preserves health, mission and plan paths with redirect refusal', async () => {
  for (const url of [undefined, 'http://localhost:4317/', 'http://127.0.0.1:54321']) {
    const { api, calls } = localAgentFixture({ url, respond: address => new Response(JSON.stringify(
      address.endsWith('/health') ? { ok: true, mode: 'loopback-only', latestRun: null } :
      address.includes('/missions/') ? { missionId: 'verify-local', status: 'passed' } :
      { ok: true, planId: 'synthetic-plan', evidenceLevel: 'plan-only' }
    )) });
    assert.equal((await api.getLocalControlRoomAgentHealth()).mode, 'loopback-only');
    assert.equal((await api.runLocalControlRoomMission('verify-local')).status, 'passed');
    assert.equal((await api.persistFounderOperatorPlan({ schemaVersion: 1, id: 'synthetic-plan', evidenceLevel: 'plan-only' })).ok, true);
    const expected = (url || 'http://127.0.0.1:4317').replace(/\/$/, '');
    assert.deepEqual(calls.map(c => c.address), [expected + '/health', expected + '/missions/verify-local', expected + '/founder-operator/plans']);
    for (const { init } of calls) {
      assert.equal(init.redirect, 'error');
      assert.equal(init.credentials, 'omit');
      assert.equal(init.referrerPolicy, 'no-referrer');
      assert.match(init.headers.Authorization, /^Bearer synthetic-local-token-/);
    }
    assert.match(calls[2].init.body, /synthetic-plan/);
  }
});

test('local agent network, HTTP, malformed and mission errors never surface untrusted messages', async () => {
  const marker = 'synthetic-untrusted-response-marker';
  for (const [respond, expected] of [
    [() => { throw new Error(marker); }, /local_agent_unavailable/],
    [() => new Response(JSON.stringify({ error: marker }), { status: 403 }), /local_agent_http_403/],
    [() => new Response(marker), /invalid_local_agent_response/],
    [() => new Response('null'), /invalid_local_agent_response/],
  ]) {
    const { api } = localAgentFixture({ respond });
    await assert.rejects(api.getLocalControlRoomAgentHealth(), error => expected.test(error.message) && !error.message.includes(marker));
  }
  const { api } = localAgentFixture({ respond: () => new Response(JSON.stringify({ missionId: 'verify-local', status: 'failed', error: marker }), { status: 500 }) });
  assert.equal((await api.runLocalControlRoomMission('verify-local')).error, 'local_agent_mission_failed');
  const malformed = localAgentFixture({ respond: () => new Response(JSON.stringify({ error: marker }), { status: 400 }) });
  await assert.rejects(malformed.api.runLocalControlRoomMission('verify-local'), /invalid_local_agent_response/);
});

test('real loopback Fetch rejects 307 POST redirects without delivering bearer or body to the target', async () => {
  let initial = 0;
  let redirected = 0;
  const server = createServer((req, res) => {
    if (req.url === '/founder-operator/plans') {
      initial++;
      req.resume();
      res.writeHead(307, { Location: '/redirect-target' });
    } else {
      redirected++;
      req.resume();
      res.writeHead(200, { 'Content-Type': 'application/json' });
    }
    res.end('{}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const { api } = localAgentFixture({
      url: `http://127.0.0.1:${server.address().port}`,
      respond: (address, init) => globalThis.fetch(address, init),
    });
    await assert.rejects(api.persistFounderOperatorPlan({ schemaVersion: 1, id: 'synthetic-plan', evidenceLevel: 'plan-only' }), /local_agent_unavailable/);
    assert.equal(initial, 1);
    assert.equal(redirected, 0);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
