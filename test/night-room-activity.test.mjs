import assert from 'node:assert/strict';
import test from 'node:test';
import { NIGHT_ANCHORS, defaultNightActivity, selectNightActivity, restoreNightActivity } from '../src/features/rooms/nightRoomActivity.ts';

const blueprintAnchors = ['door', 'desk', 'journal', 'window', 'moonChair', 'microphone', 'recordPlayer', 'floor'];

test('Night exposes every manifest anchor with a distinct bounded position and canonical pose', () => {
  assert.deepEqual(Object.keys(NIGHT_ANCHORS).sort(), [...blueprintAnchors].sort());
  assert.equal(new Set(Object.values(NIGHT_ANCHORS).map(a => a.left)).size, blueprintAnchors.length);
  for (const anchor of Object.values(NIGHT_ANCHORS)) {
    const left = Number.parseFloat(anchor.left);
    assert.ok(left >= 0 && left <= 24, 'actor remains within its width budget');
  }
  assert.equal(defaultNightActivity.anchor, 'window');
  assert.equal(selectNightActivity('desk').pose, 'writing');
  assert.equal(selectNightActivity('journal').activity, 'writing');
  assert.equal(selectNightActivity('moonChair').pose, 'moonChair');
  assert.equal(selectNightActivity('microphone').pose, 'microphone');
  assert.equal(selectNightActivity('recordPlayer').pose, 'headphones');
  assert.equal(selectNightActivity('floor').pose, 'listening');
  assert.equal(selectNightActivity('door').pose, 'neutral');
});
test('activity selection is allowlisted and never preserves malformed input', () => {
  for (const value of [null, undefined, '__proto__', 'constructor', 'unknown', {}, 1]) {
    assert.deepEqual(selectNightActivity(value), defaultNightActivity);
  }
});
test('restoration is scoped to the current session and derives activity from anchor', () => {
  for (const anchor of blueprintAnchors) {
    const record = { scope: 'synthetic-a', anchor };
    assert.deepEqual(restoreNightActivity(record, 'synthetic-a'), selectNightActivity(anchor));
    assert.deepEqual(restoreNightActivity(record, 'synthetic-b'), defaultNightActivity);
    assert.deepEqual(restoreNightActivity(record, null), defaultNightActivity);
  }
  assert.deepEqual(restoreNightActivity(null, 'synthetic-a'), defaultNightActivity);
  assert.deepEqual(restoreNightActivity({ scope: 'synthetic-a', anchor: 'invalid' }, 'synthetic-a'), defaultNightActivity);
});
