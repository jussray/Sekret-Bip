import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('Bip registers three distinct founder-only operating systems', () => {
  const agents = read('AGENTS.md');
  const superthink = read('.agents/skills/bip-superthink-os/SKILL.md');
  const superspeed = read('.agents/skills/bip-superspeed-os/SKILL.md');
  const makeover = read('.agents/skills/bip-makeover-os/SKILL.md');
  const engine = read('src/services/controlRoomFounderOperator.ts');
  const server = read('scripts/control-room-server.mjs');
  const panel = read('src/features/control-room/FounderOperatorPanel.tsx');
  const types = read('src/types/controlRoomFounderOperator.ts');

  for (const skillPath of [
    '.agents/skills/bip-superthink-os/SKILL.md',
    '.agents/skills/bip-superspeed-os/SKILL.md',
    '.agents/skills/bip-makeover-os/SKILL.md',
  ]) assert.ok(agents.includes(skillPath), `AGENTS.md must register ${skillPath}`);

  assert.match(agents, /\/superthink/);
  assert.match(agents, /\/superspeed/);
  assert.match(agents, /\/makeover/);

  assert.match(superthink, /## Bip strategic framework/);
  assert.match(superthink, /## Prompt pack/);
  assert.match(superthink, /\/superthink scout/);
  assert.match(superthink, /Never expose this operator skill.*teen- or family-facing chat surfaces/);
  assert.match(superthink, /No agent may move anyone's money/);

  assert.match(superspeed, /## Bip execution framework/);
  assert.match(superspeed, /## Prompt pack/);
  assert.match(superspeed, /\/superspeed inspect/);
  assert.match(superspeed, /one writer/);
  assert.match(superspeed, /No agent may move anyone's money/);

  assert.match(makeover, /## Bip framework/);
  assert.match(makeover, /## Prompt pack/);
  assert.match(makeover, /Never expose this skill.*teen or family-facing chat surfaces/);
  assert.match(makeover, /Never ingest or expose raw teen or parent transcripts/);
  assert.match(makeover, /Human-impacting safety.*remain with the relevant human/);
  assert.match(makeover, /No agent may move anyone's money/);
  assert.match(makeover, /fail closed/);

  assert.match(engine, /FOUNDER_OPERATOR_MODES = \[[\s\S]*'superthink'[\s\S]*'superspeed'[\s\S]*'makeover'/);
  assert.match(server, /const founderOperatorModes = \[[\s\S]*'superthink'[\s\S]*'superspeed'[\s\S]*'makeover'/);
  assert.match(types, /FounderOperatorMode = .*'superthink'.*'superspeed'.*'makeover'/);
  assert.match(panel, /SUPERTHINK · STRATEGY/);
  assert.match(panel, /SUPERSPEED · PROOF/);
  assert.match(panel, /MAKEOVER · PRODUCT EXPERIENCE/);
});

test('Bip operating systems preserve teen, parent, guardian, and operator separation', () => {
  const skills = [
    read('.agents/skills/bip-superthink-os/SKILL.md'),
    read('.agents/skills/bip-superspeed-os/SKILL.md'),
    read('.agents/skills/bip-makeover-os/SKILL.md'),
  ].join('\n');

  assert.match(skills, /founder-only/);
  assert.match(skills, /No agent may move anyone's money/);
  assert.match(skills, /cannot clear or bypass a stop|cannot clear or bypass one|cannot reset or bypass a founder stop/i);
  assert.match(skills, /exact applicable founder approval/);
  assert.match(skills, /teen/);
  assert.match(skills, /parent/);
});
