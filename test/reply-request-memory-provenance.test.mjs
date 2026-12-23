import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

// Run the real TypeScript builder with synthetic storage and deterministic
// relationship/Oracle helpers. No personal data, network or storage mutations.
const source = await readFile(new URL('../src/services/ai/buildReplyRequest.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  reportDiagnostics: true,
});
assert.equal(compiled.diagnostics.filter(d => d.category === ts.DiagnosticCategory.Error).length, 0);

function fixture() {
  let reads = 0, saves = 0;
  const relationship = { style: 'fixture' };
  const modules = {
    '@react-native-async-storage/async-storage': { getItem: async () => { reads++; return null; } },
    '../../../services/oracleRelationship': {
      loadTeenRelationshipProfile: async () => { reads++; return relationship; },
      DEFAULT_TEEN_RELATIONSHIP_PROFILE: relationship,
      learnTeenRelationshipStyle: () => relationship,
      saveTeenRelationshipProfile: async () => { saves++; },
      relationshipProfileToOracleNote: () => 'canonical relationship',
    },
    '../../../services/oracleDiscovery': {
      normalizeOracleProfile: value => value,
      buildOracleContext: () => ['canonical local oracle'],
    },
    '../../../services/sekretVoice': {
      getConversationPhase: () => 'arrival',
      buildConversationPhaseInstruction: () => 'fixture instruction',
      isArrivalMessage: () => false,
    },
  };
  const exports = {};
  new Function('require', 'exports', compiled.outputText)(name => {
    assert.ok(Object.hasOwn(modules, name), 'Unexpected dependency: ' + name);
    return modules[name];
  }, exports);
  return { build: exports.buildReplyRequest, calls: () => ({ reads, saves }) };
}

const context = { characterId: 'fixture', surface: 'companion', text: 'synthetic' };

test('valid surface context and canonical memory remain present', async () => {
  const { build } = fixture();
  const { request } = await build({ ...context, oracleContext: ['canonical oracle'], extraMemory: { teenGender: 'fixture' } });
  assert.deepEqual(request.memory, { relationshipStyle: 'canonical relationship', oracleContext: ['canonical oracle'], teenGender: 'fixture' });
});

test('supplemental memory cannot override relationship provenance', async () => {
  const { build } = fixture();
  const { request } = await build({ ...context, oracleContext: ['canonical oracle'], extraMemory: { relationshipStyle: 'unverified override' } });
  assert.equal(request.memory.relationshipStyle, 'canonical relationship');
});

test('supplemental memory cannot replace canonical Oracle context', async () => {
  const { build } = fixture();
  const { request } = await build({ ...context, oracleContext: ['canonical oracle'], extraMemory: { oracleContext: ['unverified override'] } });
  assert.deepEqual(request.memory.oracleContext, ['canonical oracle']);
});

test('supplemental memory cannot introduce absent Oracle or wellbeing context', async () => {
  const { build } = fixture();
  const { request } = await build({ ...context, extraMemory: { oracleContext: ['unverified'], wellbeingState: { state: 'invented' } } });
  assert.deepEqual(request.memory, { relationshipStyle: 'canonical relationship' });
});

test('non-string surface values and unrelated properties are ignored', async () => {
  const { build } = fixture();
  const { request } = await build({ ...context, extraMemory: { teenGender: { invalid: true }, unrelated: 'fixture' } });
  assert.deepEqual(request.memory, { relationshipStyle: 'canonical relationship' });
});

test('ephemeral Pages context neither reads nor saves nor attaches memory', async () => {
  const { build, calls } = fixture();
  const { request } = await build({ ...context, surface: 'pages', ephemeral: true, oracleContext: ['private fixture'], extraMemory: { teenGender: 'fixture', oracleContext: ['override'] } });
  assert.deepEqual(request.memory, {});
  assert.deepEqual(calls(), { reads: 0, saves: 0 });
});
