import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

// Exercise actual TypeScript modules with synthetic dependencies only. This
// is a deterministic local safety contract, not a live/user-data test.
function load(relative, requireModule) {
  const source = fs.readFileSync(new URL('../' + relative, import.meta.url), 'utf8');
  const result = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    reportDiagnostics: true,
  });
  assert.equal(result.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);
  const exports = {};
  new Function('require', 'exports', result.outputText)(requireModule, exports);
  return exports;
}
const safety = load('services/sekretSafety.ts', () => { throw Error('Unexpected safety dependency'); });
let storeCalls = 0, networkCalls = 0;
const coordinator = load('src/features/safety/safetyCoordinator.ts', name => {
  if (name === '@react-native-async-storage/async-storage') return { getItem: () => { storeCalls++; throw Error('Unexpected store read'); } };
  if (name === '@/utils/supabase') return { getSupabase: () => { networkCalls++; throw Error('Unexpected network access'); } };
  if (name === '../../../services/sekretSafety') return safety;
  throw Error('Unexpected dependency: ' + name);
});

for (const phrase of ['self-harming','abusing','assaulted']) {
  test('canonical risk inflection is handled before a send: ' + phrase, () => {
    assert.ok(safety.isCrisisInput(phrase));
    const result = coordinator.checkTextBeforePost(phrase, 'suhana');
    assert.ok(result);
    assert.equal(result.tier, 'immediate_danger');
    assert.equal(result.parentNotified, false);
    assert.ok(result.resources.some(resource => resource.action === 'call_988'));
    assert.ok(result.resources.some(resource => resource.action === 'text_741741'));
  });
}

test('existing local-only immediate and lower-tier checks remain available', () => {
  assert.equal(coordinator.checkTextBeforePost('he hits', 'sy').tier, 'immediate_danger');
  assert.equal(coordinator.checkTextBeforePost('give up', 'sy').tier, 'concerning_pattern');
  assert.equal(coordinator.checkTextBeforePost('worst day', 'sy').tier, 'emotional_support');
  assert.equal(coordinator.checkTextBeforePost('ordinary homework', 'sy'), null);
});

test('local crisis preflight never falsely claims a guardian was notified', () => {
  const result = coordinator.checkTextBeforePost('unsafe', 'suhana');
  assert.equal(result.parentNotified, false);
  assert.doesNotMatch(result.companionMessage, /parent has been.*notified/i);
  assert.equal(storeCalls, 0);
  assert.equal(networkCalls, 0);
});
