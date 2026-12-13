import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeCircleReactionCounts } from '../src/utils/circleReactions.ts';

test('Circle preserves valid reaction counts and discards malformed values', () => {
  assert.deepEqual(normalizeCircleReactionCounts({
    felt: 3, stay: 0, comfort: '9', proud: -1, strength: 1.5,
    needed: null, reminder: Infinity, solidarity: Number.MAX_SAFE_INTEGER + 1,
  }), { felt: 3, stay: 0 });
});

test('Circle treats non-object reaction payloads as no reactions', () => {
  for (const payload of [null, undefined, '9', 1, [2, 3]]) {
    assert.deepEqual(normalizeCircleReactionCounts(payload), {});
  }
});

test('all live Circle feed row mappings normalize reaction counts', () => {
  const source = readFileSync(new URL('../src/utils/sync.ts', import.meta.url), 'utf8');
  const feed = source.split('export async function loadCircleFeed(')[1]
    .split('export async function syncCircleReaction(')[0];
  assert.equal(feed.match(/normalizeCircleReactionCounts\(r\.reactions\)/g)?.length, 3);
});
