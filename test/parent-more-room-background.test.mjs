import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Parent More uses the canonical parent-room resolver and selected room style', () => {
  const source = readFileSync(new URL('../app/(parent)/more.tsx', import.meta.url), 'utf8');
  assert.match(source, /import \{ getParentRoomBg \} from '\.\.\/\.\.\/constants\/theme';/);
  assert.match(source, /source=\{getParentRoomBg\(parentRoomStyle === 'dad' \? 'dad' : 'mom'\)\}/);
  assert.doesNotMatch(source, /IMAGES\.parentHomeBg/);
});
