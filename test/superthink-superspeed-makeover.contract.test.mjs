import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const skills = {
  superthink: fs.readFileSync('systems/skills/local-superthink/SKILL.md', 'utf8'),
  superspeed: fs.readFileSync('systems/skills/local-superspeed/SKILL.md', 'utf8'),
  makeover: fs.readFileSync('systems/skills/local-makeover/SKILL.md', 'utf8'),
};
const router = fs.readFileSync('systems/skills/local-capability-mode-router/SKILL.md', 'utf8');
const cortex = fs.readFileSync('systems/skills/local-cortex/SKILL.md', 'utf8');

test('Bip founder OS modes are distinct, tiered, and discoverable', () => {
  for (const [id, text] of Object.entries(skills)) {
    assert.match(text, new RegExp('^# .*' + id, 'im'));
    assert.match(text, /## Tiers/);
    assert.match(text, /## Commands/);
    assert.match(text, /## Authority and killswitches/);
    assert.match(text, /global-founder-stop/);
    assert.match(text, /privacy-security-stop/);
    assert.match(text, /never grants execution authority|not an authority grant/i);
  }
  for (const command of ['/superthink', '/superspeed', '/makeover']) assert.ok(router.includes(command));
  assert.match(cortex, /Thirty skills/);
  assert.match(cortex, /teen safety, consent, privacy, RLS/);
});
