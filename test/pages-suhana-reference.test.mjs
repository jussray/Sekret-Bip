import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../app/(teen)/pages/index.tsx', import.meta.url), 'utf8');
const photo = new URL('../assets/images/companions/teen/raylene/pages-suhana-reference.jpg', import.meta.url);

test('Pages uses the founder-selected image for Suhana only', () => {
  assert.match(source, /const PAGES_SUHANA_PORTRAIT = require\('\.\.\/\.\.\/\.\.\/assets\/images\/companions\/teen\/raylene\/pages-suhana-reference\.jpg'\)/);
  assert.match(source, /if \(character === 'suhana'\) return PAGES_SUHANA_PORTRAIT/);
  assert.match(source, /if \(value === 'sekret'\) return 'sekret'/);
  assert.match(source, /source=\{avatarImage\(c\.id as SekretCharacterId, active \? avatarState : 'neutral'\)\}/);
  assert.match(source, /c\.id === 'raylene' && s\.suhanaTabPortrait/);
  assert.ok(fs.statSync(photo).size > 1000, 'approved cropped JPEG asset exists');
});
test('Pages retains all five canonical companions and excludes Bip Jr', () => {
  assert.match(source, /\['rylane', 'raylene', 'cloud', 'night', 'oracle', 'me'\]/);
  assert.match(source, /name: 'Suhana'/);
  assert.match(source, /name: 'Sy'/);
  assert.match(source, /name: 'Cloud'/);
  assert.match(source, /name: 'Night'/);
  assert.match(source, /name: 'Ja'/);
  assert.doesNotMatch(source, /BipJrCrew|bip-jr-1|Bip Jr\./);
});
