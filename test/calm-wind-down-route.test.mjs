import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const calm = read('screens/CalmScreen.tsx');
const route = read('app/(teen)/calm/index.tsx');
const breathe = read('app/(teen)/calm/breathe.tsx');

function openTool(action, canNavigate = true) {
  const body = calm.match(/onPress=\{\(\) => \{\s*if \(tool\.action === 'windDown'\) \{[\s\S]*?\n\s*\}\}/)?.[0];
  assert.ok(body, 'real Calm tool handler must exist');
  const calls = [];
  const context = { tool: { action }, onOpenBreathe: canNavigate ? (...args) => calls.push(['breathe', ...args]) : undefined,
    setShowBreathe: value => calls.push(['inline', value]), setScreen: name => calls.push(['screen', name]) };
  vm.runInNewContext('(' + body.slice('onPress={'.length, -1) + ')()', context);
  return calls;
}

test('Sleep Better opens the existing gentle preset instead of a fake audio player', () => {
  assert.match(calm, /label: 'Sleep\\nBetter',\s*sub: 'gentle wind-down',\s*action: 'windDown'/);
  assert.deepEqual(openTool('windDown'), [['breathe', 'belly']]);
  assert.deepEqual(openTool('breathe'), [['breathe']]);
  assert.deepEqual(openTool('windDown', false), [['inline', true]]);
  assert.deepEqual(openTool('pages'), [['screen', 'pages']]);
});

test('wind-down preset travels through the actual Expo route and safely defaults', () => {
  const callback = route.match(/onOpenBreathe=\{(\(preset\) => router\.push\([\s\S]*?\))\}/)?.[1];
  assert.ok(callback);
  const calls = [];
  const open = vm.runInNewContext(callback.replace(' as any', ''), { router: { push: x => calls.push(JSON.parse(JSON.stringify(x))) } });
  open('belly');
  open();
  assert.deepEqual(calls, [
    { pathname: '/(teen)/calm/breathe', params: { preset: 'belly' } },
    { pathname: '/(teen)/calm/breathe', params: {} },
  ]);
  const selection = breathe.match(/const initialPattern = ([^;]+);/)?.[1];
  assert.ok(selection);
  for (const [preset, expected] of [['belly','belly'], ['unknown','box'], [undefined,'box'], [['belly'],'box']]) {
    assert.equal(vm.runInNewContext(selection, {preset}), expected);
  }
  assert.match(breathe, /useState\(PATTERNS\[initialPattern\]\.steps\[0\]\.count\)/);
  assert.match(breathe, /useState\(false\)/);
});
