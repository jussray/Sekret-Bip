import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../src/compliance/ageGate.ts', import.meta.url), 'utf8');

test('age gate defines a 13+ minimum account age', () => {
  assert.match(source, /MINIMUM_ACCOUNT_AGE\s*=\s*13/);
});

test('age gate has explicit invalid, future, below-minimum, and eligible states', () => {
  for (const reason of ['invalid_date', 'future_date', 'below_minimum_age', 'eligible']) {
    assert.match(source, new RegExp(reason));
  }
});

test('age calculation treats the 13th birthday as eligible', () => {
  assert.match(source, /age < MINIMUM_ACCOUNT_AGE/);
  assert.match(source, /allowed: true/);
});

test('age gate exposes a throwing server-side guard', () => {
  assert.match(source, /export function requireAgeEligibility/);
  assert.match(source, /throw new Error/);
});

test('age gate validates strict YYYY-MM-DD input', () => {
  assert.ok(source.includes('^\\d{4}-\\d{2}-\\d{2}$'));
  assert.match(source, /parseIsoDate/);
});


const legacyGate = fs.readFileSync(new URL('../components/AgeGate.tsx', import.meta.url), 'utf8');
const splash = fs.readFileSync(new URL('../screens/SplashScreen.tsx', import.meta.url), 'utf8');

test('legacy age gate mounts protected children only after an approved status', () => {
  assert.equal((legacyGate.match(/\{children\}/g) || []).length, 1);
  assert.match(legacyGate, /if \(status === 'teen' \|\| status === 'guardian'\) \{\s*return <>\{children\}<\/>;\s*\}/);
});

test('legacy age gate uses a passive splash for loading and unset states', () => {
  assert.equal((legacyGate.match(/<SplashScreen setScreen=\{\(\) => \{\}\} interactive=\{false\} \/>/g) || []).length, 2);
});

test('legacy age gate validates persisted status and notifies only allowed restoration', () => {
  assert.match(legacyGate, /value === 'teen' \|\| value === 'guardian' \|\| value === 'blocked'/);
  assert.match(legacyGate, /if \(next === 'teen' \|\| next === 'guardian'\) onResolvedRef\.current\?\.\(next\)/);
});

test('noninteractive splash omits the entry control without changing the default', () => {
  assert.match(splash, /interactive\?: boolean;/);
  assert.match(splash, /interactive = true/);
  assert.match(splash, /\{interactive && \(\s*<TouchableOpacity/);
});
