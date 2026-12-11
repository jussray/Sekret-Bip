import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../components/AgeGate.tsx', import.meta.url), 'utf8');

test('legacy age gate only mounts protected children for an allowed status', () => {
  assert.equal((source.match(/\{children\}/g) || []).length, 1);
  assert.match(source, /if \(status === 'teen' \|\| status === 'guardian'\) \{\s*return <>\{children\}<\/>/);
});

test('legacy age gate validates persisted status and sends invalid values to the picker', () => {
  assert.match(source, /setStatus\(value === 'teen' \|\| value === 'guardian' \|\| value === 'blocked' \? value : 'unset'\)/);
});

test('blocked age selection returns to the picker instead of assigning teen status directly', () => {
  const block = source.split("if (status === 'blocked')")[1]?.split('  return (')[1];
  assert.match(block || '', /onPress=\{\(\) => setStatus\('unset'\)\}/);
  assert.doesNotMatch(block || '', /choose\('teen'\)/);
});
