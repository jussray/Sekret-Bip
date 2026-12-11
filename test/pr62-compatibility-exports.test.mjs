import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

for (const [group, names] of [
  ['safety', ['AgeGate', 'SleepGate', 'ContentSafetyBlock', 'PrivacyLabel']],
  ['shared', ['SafeAsset', 'SyncBadge', 'Analytics']],
]) {
  test(group + ' compatibility barrel exposes typed production components without silent fallback', () => {
    const source = read('src/components/' + group + '/index.ts');
    for (const name of names) {
      assert.ok(source.includes("export { " + name + " } from '../../../components/" + name + "';"), name);
      assert.match(read('components/' + name + '.tsx'), new RegExp('export function ' + name + '\\b'));
    }
    assert.doesNotMatch(source, /require\s*\(|@ts-nocheck|=>\s*null/);
  });
}

test('Pages compatibility entrypoint exposes named and default production component', () => {
  assert.match(read('src/screens/PagesScreen.tsx'), /export \{ PagesScreen, PagesScreen as default, type SavePageInput, type PagesTab \} from '\.\.\/\.\.\/screens\/PagesScreen';/);
  assert.match(read('screens/PagesScreen.tsx'), /export function PagesScreen\b/);
});
