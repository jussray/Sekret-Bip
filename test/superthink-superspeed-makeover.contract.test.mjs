import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
const paths = ['superthink','superspeed','makeover'].map(id => `systems/skills/local-${id}/SKILL.md`);
test('public founder OS registrations reveal no private operating methods', () => {
  for (const path of paths) {
    const text = fs.readFileSync(path, 'utf8');
    assert.match(text, /Public command identifier only/);
    assert.match(text, /executionAllowed: false/);
    assert.match(text, /private founder-controlled source/);
    assert.doesNotMatch(text, /## Tiers|## Framework|## Invocation prompt/);
  }
});
