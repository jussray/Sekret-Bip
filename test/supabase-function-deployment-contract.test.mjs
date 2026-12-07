import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const workflow = fs.readFileSync(new URL('../.github/workflows/deploy-supabase-function.yml', import.meta.url), 'utf8');
function step(name) {
  const marker = `      - name: ${name}\n`;
  const start = workflow.indexOf(marker);
  assert.notEqual(start, -1, `Missing step: ${name}`);
  const next = workflow.indexOf('\n      - name: ', start + marker.length);
  return { start, body: workflow.slice(start, next === -1 ? undefined : next) };
}

test('health deployment runs regression tests before the exact-main mutation gate', () => {
  const regression = step('Test runtime health deployment contract');
  const gate = step('Re-verify current main immediately before mutation');
  const deploy = step('Deploy selected function');
  assert.ok(regression.start < gate.start && gate.start < deploy.start);
  assert.match(regression.body, /if: inputs\.function_name == 'runtime-contract-health'/);
  assert.match(regression.body, /node --test test\/supabase-runtime-contract-health\.test\.mjs test\/supabase-function-deployment-contract\.test\.mjs/);
  assert.doesNotMatch(regression.body, /continue-on-error/);
  assert.match(workflow, /environment: production/);
});

test('health deployment requires a live exact-witness readback before success', () => {
  const deploy = step('Deploy selected function');
  const witness = step('Verify deployed runtime health witness');
  const summary = step('Summary');
  assert.ok(deploy.start < witness.start && witness.start < summary.start);
  assert.match(witness.body, /if: inputs\.function_name == 'runtime-contract-health'/);
  assert.match(witness.body, /id: runtime_witness/);
  assert.match(witness.body, /node scripts\/verify-supabase-runtime-contract-health\.mjs/);
  assert.doesNotMatch(witness.body, /continue-on-error|\|\| true/);
  assert.doesNotMatch(summary.body, /always\(\)|continue-on-error/);
});

test('retain health verification evidence even when the live witness fails', () => {
  const evidence = step('Retain runtime health verification evidence');
  assert.ok(evidence.start > step('Verify deployed runtime health witness').start);
  assert.match(evidence.body, /always\(\)/);
  assert.match(evidence.body, /steps\.runtime_witness\.outcome == 'success'/);
  assert.match(evidence.body, /steps\.runtime_witness\.outcome == 'failure'/);
  assert.match(evidence.body, /path: artifacts\/supabase-runtime-contract-health\.json/);
  assert.match(evidence.body, /if-no-files-found: error/);
});
