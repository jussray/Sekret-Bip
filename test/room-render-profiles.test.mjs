import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('../src/motion/roomRenderProfiles.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { ROOM_RENDER_PROFILES, resolveRoomRenderProfile } = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));

test('missing, invalid and old saved preferences preserve original art', () => {
  for (const value of [undefined, null, '', 'unknown', 3, {}]) {
    assert.equal(resolveRoomRenderProfile(value).id, 'canon');
    assert.equal(resolveRoomRenderProfile(value).tint, 'transparent');
  }
});
test('each selectable profile is distinct, bounded and static', () => {
  assert.deepEqual(ROOM_RENDER_PROFILES.map(p => p.id), ['canon', 'moonlit', 'golden']);
  assert.equal(new Set(ROOM_RENDER_PROFILES.map(p => p.tint)).size, 3);
  for (const p of ROOM_RENDER_PROFILES.slice(1)) {
    const match = /^rgba\(\d+,\d+,\d+,(0\.\d+)\)$/.exec(p.tint);
    assert.ok(match);
    assert.ok(Number(match[1]) <= 0.1);
    assert.equal(resolveRoomRenderProfile(p.id), p);
  }
});
test('selection is wired to the existing room config and grades the room before the companion', () => {
  const screen = readFileSync(new URL('../screens/UserRoomScreen.tsx', import.meta.url), 'utf8');
  assert.match(screen, /renderProfile: profile.id/);
  assert.match(screen, /resolveRoomRenderProfile\(userRoom.renderProfile\)/);
  assert.match(screen, /AsyncStorage.setItem\(STORAGE_KEY, JSON.stringify\(cfg\)\)/);
  assert.ok(screen.indexOf('testID="room-cinematic-grade"') > screen.indexOf('<BareRoomRenderer'));
  assert.ok(screen.indexOf('testID="room-cinematic-grade"') < screen.indexOf('testID="room-companion-visual"'));
  assert.match(screen, /roomRenderProfile.id !== 'canon'/);
});
