import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('both Teen Room mood-check-in hotspots lead to Calm rather than More', () => {
  const screen = read('screens/UserRoomScreen.tsx');
  const spots = screen.split('\n').filter((line) => line.includes("id: 'moodCheckIn'"));
  assert.equal(spots.length, 2, 'both existing room layouts retain their mood shortcut');
  for (const spot of spots) {
    assert.match(spot, /target:\s*'calm'/);
    assert.match(spot, /label:\s*'Mood Check-In/);
  }
  assert.match(screen, /onPress=\{\(\) => handleHotspot\(spot.target\)\}/);
  assert.match(screen, /setScreen\(target\)/);
});

test('the shortcut uses the existing Teen route, not a Parent dashboard', () => {
  const room = read('app/(teen)/room.tsx');
  const sharedRoutes = read('src/shared/routes.ts');
  const teenRoutes = read('src/teen/routes.ts');
  assert.match(room, /routeForSide\('teen', screen\)/);
  assert.match(sharedRoutes, /calm:\s*TEEN_ROUTES\.calm/);
  assert.match(teenRoutes, /calm:\s*['"]\/\(teen\)\/calm['"]/);
});

test('Calm exposes the existing mood picker and its existing state handler', () => {
  const route = read('app/(teen)/calm/index.tsx');
  const screen = read('screens/CalmScreen.tsx');
  assert.match(route, /setMood=\{setMood\}/);
  assert.match(screen, /How are you feeling right now\?/);
  assert.match(screen, /onPress=\{\(\) => setMood\(chip.label\)\}/);
});
