import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { reviewSkillDigests } from '../scripts/devskim-skills-digest.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'skill-review-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, '.agents/skills/example');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'SKILL.md'), 'example\n');
  const digest = createHash('sha256').update('SKILL.md').update('example\n').digest('hex');
  const lock = { version: 1, skills: { example: { source: 'cloudflare/skills', sourceType: 'github', skillPath: 'skills/example/SKILL.md', computedHash: digest } } };
  const source = JSON.stringify(lock, null, 2) + '\n';
  writeFileSync(join(root, 'skills-lock.json'), source);
  const line = source.split('\n').findIndex(s => s.includes('computedHash')) + 1;
  const finding = { ruleId: 'DS173237', locations: [{ physicalLocation: { artifactLocation: { uri: 'skills-lock.json' }, region: { startLine: line, startColumn: 22, endLine: line, endColumn: 88, snippet: { text: JSON.stringify(digest) } } } }] };
  const sarif = { version: '2.1.0', runs: [{ tool: { driver: { name: 'devskim' } }, results: [finding] }] };
  return { root, folder, lock, finding, sarif, source };
}

test('only a reproducible digest in the exact lockfile location is classified', t => {
  const { root, sarif } = fixture(t);
  const original = structuredClone(sarif);
  const reviewed = reviewSkillDigests(root, sarif);
  assert.equal(reviewed.reviewed.runs[0].results.length, 0);
  assert.equal(reviewed.receipt.confirmed.length, 1);
  assert.deepEqual(sarif, original);
});

test('modified installed bytes retain the security finding', t => {
  const { root, folder, sarif } = fixture(t);
  writeFileSync(join(folder, 'SKILL.md'), 'changed\n');
  const reviewed = reviewSkillDigests(root, sarif);
  assert.equal(reviewed.reviewed.runs[0].results.length, 1);
  assert.equal(reviewed.receipt.confirmed.length, 0);
});

test('different rule, path, region, or multiple locations are not classified', t => {
  const { root, sarif, finding } = fixture(t);
  const variants = [structuredClone(finding), structuredClone(finding), structuredClone(finding), structuredClone(finding)];
  variants[0].ruleId = 'DS999999';
  variants[1].locations[0].physicalLocation.artifactLocation.uri = 'other.json';
  variants[2].locations[0].physicalLocation.region.startColumn = 1;
  variants[3].locations.push(structuredClone(finding.locations[0]));
  sarif.runs[0].results = variants;
  assert.deepEqual(reviewSkillDigests(root, sarif).reviewed.runs[0].results, variants);
});

test('unapproved origin or noncanonical lockfile retains the finding', t => {
  const { root, lock, sarif } = fixture(t);
  lock.skills.example.source = 'unknown/skills';
  writeFileSync(join(root, 'skills-lock.json'), JSON.stringify(lock, null, 2) + '\n');
  assert.equal(reviewSkillDigests(root, sarif).receipt.confirmed.length, 0);
  lock.skills.example.source = 'cloudflare/skills';
  writeFileSync(join(root, 'skills-lock.json'), JSON.stringify(lock));
  assert.equal(reviewSkillDigests(root, sarif).receipt.confirmed.length, 0);
});

test('symlinks cannot establish digest proof', t => {
  const { root, folder, sarif } = fixture(t);
  symlinkSync(join(folder, 'SKILL.md'), join(folder, 'alias'));
  assert.equal(reviewSkillDigests(root, sarif).receipt.confirmed.length, 0);
});

test('a reproducible digest from the unrelated Supabase baseline is left unchanged', t => {
  const { root, lock, sarif } = fixture(t);
  lock.skills.example.source = 'supabase/agent-skills';
  writeFileSync(join(root, 'skills-lock.json'), JSON.stringify(lock, null, 2) + '\n');
  const result = reviewSkillDigests(root, sarif);
  assert.deepEqual(result.reviewed, sarif);
  assert.equal(result.receipt.confirmed.length, 0);
});

test('skill entries with an extra field are not reviewed', t => {
  const { root, lock, sarif } = fixture(t);
  lock.skills.example.extra = true;
  writeFileSync(join(root, 'skills-lock.json'), JSON.stringify(lock, null, 2) + '\n');
  const result = reviewSkillDigests(root, sarif);
  assert.deepEqual(result.reviewed, sarif);
  assert.equal(result.receipt.confirmed.length, 0);
});

test('only a regular lockfile can establish digest proof', t => {
  const { root, sarif, source } = fixture(t);
  const lockPath = join(root, 'skills-lock.json');
  rmSync(lockPath);
  mkdirSync(lockPath);
  assert.deepEqual(reviewSkillDigests(root, sarif).reviewed, sarif);
  rmSync(lockPath, { recursive: true });
  const target = join(root, 'other-lock.json');
  writeFileSync(target, source);
  symlinkSync(target, lockPath);
  assert.deepEqual(reviewSkillDigests(root, sarif).reviewed, sarif);
});
