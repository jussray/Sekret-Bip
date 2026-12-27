import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

const state = read('services/wellbeingState.ts');
const builder = read('src/services/ai/buildReplyRequest.ts');
const voice = read('hooks/useVoiceBipIntelligence.ts');
const history = read('screens/MeaningfulHistoryScreen.tsx');

test('wellbeing state is a read model over the existing memory authority', () => {
  assert.match(state, /on-device read model over existing Se'kret memory/i);
  assert.match(state, /loadSekretMemory/);
  assert.match(state, /summarizeSekretMemory/);
  assert.doesNotMatch(state, /diagnosis\s*:/i);
  assert.doesNotMatch(state, /disorder\s*:/i);
  assert.doesNotMatch(state, /riskScore\s*:/i);
});

test('derived observations retain provenance and bounded confidence', () => {
  assert.match(state, /evidenceCount: number/);
  assert.match(state, /basis: 'explicit-user-records' \| 'interaction-pattern'/);
  assert.match(state, /'emerging' \| 'growing' \| 'strong'/);
  assert.doesNotMatch(state, /MAX_PROVIDER_CONTEXT|buildWellbeingContext/);
});

test('dismissal ledger fails closed instead of silently reviving rejected observations', () => {
  assert.match(state, /WELLBEING_DISMISSALS_READ_FAILED/);
  const loadDismissed = state.match(/async function loadDismissed\(\): Promise<DismissedObservation\[]> \{([\s\S]*?)\n\}/)?.[1] ?? '';
  assert.match(loadDismissed, /throw new Error\('WELLBEING_DISMISSALS_READ_FAILED'\)/);
  assert.doesNotMatch(loadDismissed, /catch\s*\{[\s\S]*?return \[]/);
});

test('private observations stay local and do not become automatic companion memory', () => {
  assert.match(voice, /prepareVoiceBipIntelligence/);
  assert.doesNotMatch(voice, /updateSekretMemory|loadSekretMemory|sekret_companion_memory/);
  assert.doesNotMatch(builder, /loadWellbeingState|buildWellbeingContext|wellbeingContext/);
  assert.doesNotMatch(state, /buildWellbeingContext|MAX_PROVIDER_CONTEXT/);
});

test('surface extra memory cannot overwrite canonical reply provenance', () => {
  assert.match(builder, /typeof ctx\.extraMemory\?\.teenGender === 'string'/);
  assert.doesNotMatch(builder, /\.\.\.\(ctx\.extraMemory \?\? \{\}\)/);
  assert.doesNotMatch(builder, /wellbeingContext/);
});

test('optional Oracle fallback is visible as a fixed event without exposing stored profile content', () => {
  assert.match(builder, /console\.warn\('ORACLE_CONTEXT_UNAVAILABLE'\)/);
  assert.doesNotMatch(builder, /console\.(?:warn|error)\([^\n]*(?:raw|profile|error|cause)[^\n]*\)/i);
});

test('history surface exposes observations, rejection, and truthful load failure', () => {
  assert.match(history, /What Se'kret is noticing/);
  assert.match(history, /These are observations, not diagnoses/);
  assert.match(history, /does not add them to companion memory or share them with your parent/i);
  assert.match(history, /dismissWellbeingObservation/);
  assert.match(history, />Not me<\/Text>/);
  assert.match(history, /Promise\.allSettled/);
  assert.match(history, /Couldn't load your private observations/);
  assert.match(history, /Couldn't save that correction/);
  assert.match(history, /minHeight: 44/);
});
