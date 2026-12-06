import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isMatchingPasswordGrant } from '../scripts/live-auth-provider-proof.mjs';

const fixture = { access_token: 'fixture', user: { id: 'fixture-user', email: 'fixture@example.test', is_anonymous: false } };

test('provider proof uses a fixed-size timing-safe identity comparison', () => {
  const source = readFileSync(new URL('../scripts/live-auth-provider-proof.mjs', import.meta.url), 'utf8');
  assert.match(source, /timingSafeEqual\s*\(/);
  assert.match(source, /createHash\('sha256'\)/);
  assert.doesNotMatch(source, /user\.email\.trim\(\)\.toLowerCase\(\)\s*===/);
});

test('provider proof preserves normalized matching and rejects mismatched identities', () => {
  assert.equal(isMatchingPasswordGrant(200, fixture, ' FIXTURE@example.test '), true);
  assert.equal(isMatchingPasswordGrant(200, fixture, 'fixturE@example.test.extra'), false);
  assert.equal(isMatchingPasswordGrant(200, fixture, 'different@example.test'), false);
  assert.equal(isMatchingPasswordGrant(200, fixture, ''), false);
  assert.equal(isMatchingPasswordGrant(200, fixture, null), false);
});

test('provider proof rejects anonymous, missing-token and non-success responses', () => {
  assert.equal(isMatchingPasswordGrant(200, { ...fixture, user: { ...fixture.user, is_anonymous: true } }, fixture.user.email), false);
  assert.equal(isMatchingPasswordGrant(200, { ...fixture, access_token: '' }, fixture.user.email), false);
  assert.equal(isMatchingPasswordGrant(200, { ...fixture, user: { ...fixture.user, id: '' } }, fixture.user.email), false);
  assert.equal(isMatchingPasswordGrant(200, { ...fixture, user: { ...fixture.user, email: null } }, fixture.user.email), false);
  assert.equal(isMatchingPasswordGrant(401, fixture, fixture.user.email), false);
});
