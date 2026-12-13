import assert from 'node:assert/strict';
import test from 'node:test';
import { withDevSide } from '../src/utils/devSplitPreviewUrl.mjs';

test('keeps preview links same-origin and relative', () => {
  assert.equal(withDevSide('/room', 'teen'), '/room?bipDevSide=teen');
  assert.equal(withDevSide('/dashboard?tab=one#top', 'parent'), '/dashboard?tab=one&bipDevSide=parent#top');
  const fallback = '/?bipDevSide=teen';
  for (const unsafe of ['https://evil.example/steal', '//evil.example/steal', '/\\evil.example', '/%2e%2e//evil.example', 'javascript:alert(1)', 'data:text/html,test', ' /\\evil.example ']) {
    assert.equal(withDevSide(unsafe, 'teen'), fallback, unsafe);
  }
});

test('overrides an existing side query parameter without duplication', () => {
  assert.equal(withDevSide('/room?bipDevSide=parent&tab=one', 'teen'), '/room?bipDevSide=teen&tab=one');
  assert.equal(withDevSide('/room?bipDevSide=parent&bipDevSide=parent', 'teen'), '/room?bipDevSide=teen');
});
