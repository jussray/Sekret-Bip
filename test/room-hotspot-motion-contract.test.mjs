import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(
  new URL('../src/components/room/hotspots/RoomHotspot.tsx', import.meta.url),
  'utf8',
);

test('room hotspots follow live viewport dimensions instead of module-scope screen constants', () => {
  assert.match(source, /useWindowDimensions/);
  assert.match(source, /viewportWidth \* x/);
  assert.match(source, /viewportHeight \* y/);
  assert.doesNotMatch(source, /Dimensions\.get\(['"]window['"]\)/);
});

test('room hotspot labels use Reanimated timing plus spring motion', () => {
  assert.match(source, /useSharedValue/);
  assert.match(source, /useAnimatedStyle/);
  assert.match(source, /withTiming/);
  assert.match(source, /withSpring/);
  assert.match(source, /labelScale\.value/);
  assert.match(source, /labelOffsetY\.value/);
});

test('room hotspot motion cleans timers and UI-thread animations on unmount', () => {
  assert.match(source, /clearHideTimer/);
  assert.match(source, /cancelAnimation\(labelOpacity\)/);
  assert.match(source, /cancelAnimation\(labelScale\)/);
  assert.match(source, /cancelAnimation\(labelOffsetY\)/);
});

test('room hotspots expose deterministic interaction witnesses for browser proof', () => {
  assert.match(source, /testID={`room-hotspot-\$\{id\}`}/);
  assert.match(source, /testID={`room-hotspot-\$\{id\}-button`}/);
  assert.match(source, /testID={`room-hotspot-\$\{id\}-label`}/);
});

test('reduced motion presents and clears labels immediately without invoking animation', () => {
  for (const [handler, visible] of [['revealLabel', 1], ['hideLabel', 0]]) {
    const start = source.indexOf('const ' + handler + ' = useCallback(');
    assert.ok(start >= 0);
    const callback = source.slice(start, source.indexOf('  }, [', start));
    const branch = callback.match(/if \(reduceMotion\) \{([\s\S]*?)\n    \}/)?.[1];
    assert.ok(branch, handler + ' must have a reduced-motion branch');
    assert.match(branch, new RegExp('labelOpacity\\.value = ' + visible + ';'));
    assert.match(branch, /labelScale\.value = 1;/);
    assert.match(branch, /labelOffsetY\.value = 0;/);
    assert.doesNotMatch(branch, /withTiming|withSpring|withRepeat/);
    assert.match(branch, /return;/);
    if (visible) assert.match(branch, /setTimeout\(hideLabel, 2000\)/);
    else assert.match(branch, /setShowLabel\(false\)/);
  }
});
