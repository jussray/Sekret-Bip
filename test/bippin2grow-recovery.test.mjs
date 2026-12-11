import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(new URL('../screens/GrowthScreen.tsx', import.meta.url), 'utf8');
test('growth restores mood-driven guidance and retains the separate Bippin2 guide', () => {
  assert.match(source, /getMoodEngine\(mood\)/);
  for (const field of ['room', 'title', 'message', 'action']) assert.ok(source.includes('{growthGuidance.' + field + '}'), field);
  assert.match(source, /setScreen\('bippin2'\)/);
  assert.ok(source.includes('Bippin2Grow'));
  for (const key of ['focus','confidence','mindset','money','school','social','habits']) assert.ok(source.includes("key: '" + key + "'"), key);
});
