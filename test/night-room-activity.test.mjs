import assert from 'node:assert/strict';
import test from 'node:test';
import { NIGHT_ANCHORS, defaultNightActivity, selectNightActivity, restoreNightActivity } from '../src/features/rooms/nightRoomActivity.ts';

test('Night has three distinct deterministic anchor positions and canonical poses', () => {
  assert.deepEqual(Object.keys(NIGHT_ANCHORS), ['window', 'desk', 'moonChair']);
  assert.equal(new Set(Object.values(NIGHT_ANCHORS).map(a => a.left)).size, 3);
  assert.equal(defaultNightActivity.anchor, 'window');
  assert.equal(selectNightActivity('desk').pose, 'writing');
  assert.equal(selectNightActivity('moonChair').pose, 'moonChair');
});
test('activity selection is allowlisted and never preserves malformed input', () => {
  for (const value of [null, undefined, '__proto__', 'constructor', 'unknown', {}, 1]) {
    assert.deepEqual(selectNightActivity(value), defaultNightActivity);
  }
});
test('restoration is scoped to the current session and derives activity from anchor', () => {
  const record = { scope: 'synthetic-a', anchor: 'desk' };
  assert.equal(restoreNightActivity(record, 'synthetic-a').activity, 'writing');
  assert.deepEqual(restoreNightActivity(record, 'synthetic-b'), defaultNightActivity);
  assert.deepEqual(restoreNightActivity(record, null), defaultNightActivity);
  assert.deepEqual(restoreNightActivity(null, 'synthetic-a'), defaultNightActivity);
  assert.deepEqual(restoreNightActivity({ scope: 'synthetic-a', anchor: 'invalid' }, 'synthetic-a'), defaultNightActivity);
});
