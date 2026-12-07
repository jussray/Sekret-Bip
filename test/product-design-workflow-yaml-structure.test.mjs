import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workflow = readFileSync(new URL('../.github/workflows/product-design-playwright-proof.yml', import.meta.url), 'utf8');

function namedStepBlock(name) {
  const marker = '- name: ' + name;
  const start = workflow.indexOf(marker);
  assert.notEqual(start, -1, 'missing workflow step: ' + name);
  const rest = workflow.slice(start + marker.length);
  const nextNamed = rest.search(/\n\s*- name: /);
  return nextNamed >= 0 ? workflow.slice(start, start + marker.length + nextNamed) : workflow.slice(start);
}

for (const name of ['Verify Product Design contracts', 'Capture exact-head Product Design evidence']) {
  test(name + ' has exactly one run command', () => {
    const block = namedStepBlock(name);
    const runKeys = block.match(/^\s+run:/gm) ?? [];
    assert.equal(runKeys.length, 1, name + ' must not contain duplicate YAML run keys');
  });
}

test('merged Product Design coverage preserves both scrapbook and front-door canon proofs', () => {
  const contracts = namedStepBlock('Verify Product Design contracts');
  assert.match(contracts, /test\/scrapbook-ui-contract\.test\.mjs/);
  assert.match(contracts, /test\/front-door-final-canon\.test\.mjs/);

  const playwright = namedStepBlock('Capture exact-head Product Design evidence');
  assert.match(playwright, /e2e\/scrapbook-companion-check-in\.spec\.ts/);
  assert.match(playwright, /e2e\/front-door-final-canon\.spec\.ts/);
});
