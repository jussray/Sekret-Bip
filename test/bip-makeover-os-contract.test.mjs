import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('Bip Makeover stays founder-only and preserves teen/family privacy boundaries', () => {
  const agents = read('AGENTS.md');
  const makeover = read('.agents/skills/bip-makeover-os/SKILL.md');
  const superthink = read('.agents/skills/bip-superthink-os/SKILL.md');
  const superspeed = read('.agents/skills/bip-superspeed-os/SKILL.md');

  assert.match(agents, /\/superthink/);
  assert.match(agents, /\/superspeed/);
  assert.match(agents, /\/makeover/);
  assert.match(makeover, /Never expose this skill.*teen or family-facing chat surfaces/);
  assert.match(makeover, /Never ingest or expose raw teen or parent transcripts/);
  assert.match(makeover, /Human-impacting safety.*remain with the relevant human/);
  assert.match(makeover, /No agent may move anyone's money/);
  assert.match(makeover, /fail closed/);
  assert.match(superthink, /Never expose this operator skill to teen or family-facing chat surfaces/);
  assert.match(superspeed, /Never expose this operator skill to teen or family-facing chat surfaces/);
});
