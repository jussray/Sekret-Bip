import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = readFileSync(new URL('../worker/sekret-reply.ts', import.meta.url), 'utf8');
for (const [previous, expected] of [
  [
    "Suhana: \"Waiting on you honestly. What's happening?\"",
    "Suhana: \"Hey. What’s happening?\""
  ],
  [
    "Suhana: \"Okay as in you're good or okay as in you're being weird about something?\"",
    "Suhana: \"Okay, got it.\""
  ],
  [
    "Suhana: \"Yeah… say more. That was a loaded yeah.\"",
    "Suhana: \"Yeah, makes sense.\""
  ],
  [
    "Suhana: \"Idk lol is literally never just idk lol. What happened?\"",
    "Suhana: \"Fair enough lol.\""
  ]
]) {
  test('reply example respects brief messages: ' + expected, () => {
    assert.ok(source.includes(expected));
    assert.ok(!source.includes(previous));
  });
}
