import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const targets = path => {
  const block = read(path).match(/const QUICK_ACCESS = \[([\s\S]*?)\n\];/);
  assert.ok(block, 'quick access registry exists');
  return [...block[1].matchAll(/target:\s*(?:'([^']+)'|(null))/g)].map(match => match[1] ?? null);
};

test('Manhood quick access has six explicit navigation targets', () => {
  assert.deepEqual(targets('screens/ManhoodScreen.tsx'), ['sekret', 'sekret', 'growth', 'sekret', 'sekret', 'pages']);
});

test('Womanhood quick access has six explicit navigation targets', () => {
  assert.deepEqual(targets('screens/WomanhoodScreen.tsx'), ['periodCalendar', 'periodCalendar', 'mindReset', 'calm', 'sekret', 'pages']);
});
