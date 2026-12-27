import assert from 'node:assert/strict';
import test from 'node:test';
import { authenticate } from '../worker/auth.ts';
import {
  observeFetchRequest,
  reciprocalContainmentEnabled,
  reciprocalTelemetryRecord,
  syntheticFetchResponse,
} from '../security/reciprocal-ingress.mjs';

test('local first-party boundary leaves ordinary navigation untouched and independently denies unauthenticated companion access', async () => {
  // These Request objects are never sent. Only source-owned functions run.
  // No real account, credentials, customer content, external URL or scan.
  const oldFetch = globalThis.fetch;
  let attemptedNetwork = 0;
  globalThis.fetch = async () => {
    attemptedNetwork++;
    throw new Error('NETWORK_FORBIDDEN_IN_LOCAL_FIXTURE');
  };
  try {
    const fixture = new Request('https://synthetic.invalid/health');
    const observation = await observeFetchRequest(fixture, {}, 'sekret-backend');
    assert.equal(observation.verdict, 'OBSERVE');
    assert.equal(observation.meaningful, false);
    assert.equal(observation.hallway.active, false);
    assert.equal(syntheticFetchResponse(observation), null);
    assert.equal(reciprocalTelemetryRecord(observation), null);
    assert.equal(reciprocalContainmentEnabled({}), false);

    const guest = new Request('https://synthetic.invalid/api/sekret/reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const unavailable = await authenticate(guest, { SEKRET_AUTH_MODE: 'required' });
    assert.equal(unavailable.ok, false);
    assert.equal(unavailable.status, 503);
    const denied = await authenticate(guest, {
      SEKRET_AUTH_MODE: 'required', SUPABASE_URL: 'https://synthetic.invalid',
    });
    assert.equal(denied.ok, false);
    assert.equal(denied.status, 401);
    assert.equal(attemptedNetwork, 0);
  } finally {
    globalThis.fetch = oldFetch;
  }
});
