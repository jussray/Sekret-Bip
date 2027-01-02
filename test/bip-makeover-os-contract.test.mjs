import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('Bip exposes only public-safe registrations for its three founder OS modes', () => {
  const agents = read('AGENTS.md');
  const gptRouter = read('.ai-skills/gpts/capability-mode-router.md');
  const commandCatalog = read('.ai-skills/universal-commands.md');
  const skills = [
    read('.agents/skills/bip-superthink-os/SKILL.md'),
    read('.agents/skills/bip-superspeed-os/SKILL.md'),
    read('.agents/skills/bip-makeover-os/SKILL.md'),
  ];

  for (const skill of skills) {
    assert.match(skill, /executionAllowed: `false`/);
    assert.match(skill, /private founder-controlled profile/);
    assert.match(skill, /No agent may move anyone's money/);
    assert.match(skill, /founder STOP\/revocation/);
    assert.doesNotMatch(skill, /Prompt pack|proprietary prompt text|## Tiers/);
  }

  for (const [command, path] of [
    ['/superthink', '.agents/skills/bip-superthink-os/SKILL.md'],
    ['/superspeed', '.agents/skills/bip-superspeed-os/SKILL.md'],
    ['/makeover', '.agents/skills/bip-makeover-os/SKILL.md'],
  ]) {
    assert.ok(agents.includes(command), `AGENTS.md missing ${command}`);
    assert.ok(agents.includes(path), `AGENTS.md missing registration for ${path}`);
  }

  assert.match(agents, /Detailed tiers, frameworks, prompt packs, and proprietary methods are intentionally not stored/);
  assert.match(gptRouter, /Public command registration only/);
  assert.match(gptRouter, /authorized private founder-controlled profile/);
  assert.match(gptRouter, /### \/makeover — Founder Product Experience Review/);
  assert.doesNotMatch(gptRouter, /Use four tiers:/);
  assert.match(commandCatalog, /detailed profile remains private/);
  assert.match(commandCatalog, /`\/makeover`.*Founder Product Experience Review/);
  assert.doesNotMatch(commandCatalog, /Scout → Architect → Adversary → Decision/);
});

test('Bip command names are registered in the founder operator planner and server allowlist', () => {
  const engine = read('src/services/controlRoomFounderOperator.ts');
  const server = read('scripts/control-room-server.mjs');
  const panel = read('src/features/control-room/FounderOperatorPanel.tsx');
  const types = read('src/types/controlRoomFounderOperator.ts');

  assert.match(engine, /FOUNDER_OPERATOR_MODES = \[[\s\S]*'superthink'[\s\S]*'superspeed'[\s\S]*'makeover'/);
  assert.match(server, /const founderOperatorModes = \[[\s\S]*'superthink'[\s\S]*'superspeed'[\s\S]*'makeover'/);
  assert.match(types, /FounderOperatorMode = .*'superthink'.*'superspeed'.*'makeover'/);
  assert.match(panel, /SUPERTHINK · STRATEGY/);
  assert.match(panel, /SUPERSPEED · PROOF/);
  assert.match(panel, /MAKEOVER · PRODUCT EXPERIENCE/);
});
