import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeFunnelPayload } from '../src/utils/telemetryPayload.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('telemetry module exports trackAnalyticsEvent and writes to analytics_events table', async () => {
  const source = await read('src/utils/telemetry.ts');
  assert.match(source, /export async function trackAnalyticsEvent/);
  assert.match(source, /analytics_events/);
  assert.match(source, /signup_attempted/);
  assert.match(source, /teen_age_selected/);
});

test('analytics writes remain best-effort without logging private payloads or provider errors', async () => {
  const source = await read('src/utils/telemetry.ts');
  assert.doesNotMatch(source, /console\.(?:warn|error|log|info)\s*\(/);
  assert.match(source, /if \(error\) return false/);
});

test('signup screen instruments signup_attempted telemetry', async () => {
  const source = await read('app/(auth)/signup.tsx');
  assert.match(source, /trackAnalyticsEvent/);
  assert.match(source, /signup_attempted/);
  assert.match(source, /side:\s*preferredSide/);
});

test('welcome onboarding screen instruments teen_age_selected telemetry', async () => {
  const source = await read('app/(onboarding)/welcome.tsx');
  assert.match(source, /trackAnalyticsEvent/);
  assert.match(source, /teen_age_selected/);
});

test('find-family doorway route enforces safety disclaimers and recommendation contracts', async () => {
  const source = await read('app/find-family.tsx');
  assert.match(source, /Find your doorway/);
  assert.match(source, /Suggestions don’t verify age or grant access/);
  assert.match(source, /recommendDestination/);
  assert.match(source, /Bip Jr\. \+ Family/);
  assert.match(source, /Teen Space/);
});

test('front door web welcome screen integrates doorway helper link', async () => {
  const source = await read('screens/WebWelcomeScreen.tsx');
  assert.match(source, /web-welcome-find-doorway/);
  assert.match(source, /\/find-family/);
});

test('web-gateway migration provisions public.analytics_events insert access', async () => {
  const sql = await read('supabase/migrations/20261125204810_web_gateway_telemetry_and_family_links.sql');
  assert.match(sql, /create table if not exists public\.analytics_events/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /user_id is null/);
  assert.match(sql, /grant insert \(event_name, payload\) on public\.analytics_events to anon, authenticated/);
  assert.match(sql, /revoke all on public\.analytics_events from public, anon, authenticated/);
  assert.match(sql, /grant select on public\.analytics_events to service_role/);
  assert.doesNotMatch(sql, /with check \(true\)|grant select on public\.analytics_events to authenticated/);
});

test('telemetry never looks up or writes account identifiers and rejects invalid inputs before insert', async () => {
  const source = await read('src/utils/telemetry.ts');
  assert.doesNotMatch(source, /getUser\(|user_id:|userId/);
  assert.match(source, /if \(!approved\) return false/);
  assert.match(source, /payload: approved/);
  assert.match(source, /catch\s*\{\s*return false;\s*\}/);
});

test('approved funnel events retain only enumerated values', () => {
  for (const side of ['teen', 'parent']) {
    assert.deepEqual(normalizeFunnelPayload('signup_attempted', {side, age_band: null}), {side, age_band: null});
  }
  for (const age_band of ['under-13', '13-15', '16-17', '18-19', 'parent']) {
    assert.deepEqual(normalizeFunnelPayload('teen_age_selected', {age_band}), {age_band});
  }
});

test('unknown, malformed, or extra data is rejected', () => {
  for (const [name, payload] of [
    ['unknown', {}], ['signup_attempted', {side: 'other', age_band: null}],
    ['signup_attempted', {side: 'teen'}], ['signup_attempted', {side: 'teen', age_band: null, extra: 'value'}],
    ['teen_age_selected', {age_band: '18+'}], ['teen_age_selected', {age_band: '13-15', extra: 'value'}],
    ['teen_age_selected', {age_band: ['13-15']}], ['teen_age_selected', null], ['teen_age_selected', []],
  ]) assert.equal(normalizeFunnelPayload(name, payload), null);
});


test('doorway recommendations stay local without collecting visitor input or input length', async () => {
  const source = await read('app/find-family.tsx');
  assert.doesNotMatch(source, /trackAnalyticsEvent|gateway_recommendation_requested|char_length/);
  assert.match(source, /recommendDestination\(trimmed\)/);
  assert.match(source, /setResult\(rec\)/);
});
