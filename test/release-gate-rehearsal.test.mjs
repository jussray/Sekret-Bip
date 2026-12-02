import test from 'node:test';
import assert from 'node:assert/strict';
import { validateEvidence, validateProvider, parseTestSummary } from '../scripts/release-gate-rehearsal.mjs';
const expected = {repository:'jussray/Sekret-Bip', head:'a'.repeat(40), base:'b'.repeat(40), lane:'front-door'};
const evidence = {...expected, scope:'source-contract-only', provider:'cloudflare', status:'success', tests:3, passed:3, failed:0, skipped:0, todo:0};
test('accepts complete source-contract evidence only', () => assert.doesNotThrow(() => validateEvidence(expected,evidence)));
test('rejects stale head and stale base', () => {
  for (const key of ['head','base']) assert.throws(() => validateEvidence(expected,{...evidence,[key]:'c'.repeat(40)}));
});
test('rejects missing, skipped, failed and empty evidence', () => {
  for (const input of [null,{...evidence,status:'skipped'},{...evidence,skipped:1},{...evidence,failed:1},{...evidence,todo:1},{...evidence,tests:0},{...evidence,passed:2}]) assert.throws(() => validateEvidence(expected,input));
});
test('rejects repository, lane, provider and authority scope mismatch', () => {
  for (const input of [{...evidence,repository:'other/repo'},{...evidence,lane:'preview-smoke'},{...evidence,provider:'vercel'},{...evidence,scope:'production'}]) assert.throws(() => validateEvidence(expected,input));
});
test('rejects provider ownership mismatch and missing planned-worker boundary', () => {
  const config={providerInventory:{workers:['bip','sekret-backend'],founderGatedPlannedWorkers:['sekret-backend-alpha'],pages:['sekret-bip']},production:{pages:{name:'sekret-bip'},worker:{name:'sekret-backend'}},nonProduction:{worker:{name:'sekret-backend-alpha',status:'founder-gated-not-deployed'}}};
  assert.doesNotThrow(()=>validateProvider(config));
  assert.throws(()=>validateProvider({...config,production:{...config.production,worker:{name:'wrong'}}}));
  assert.throws(()=>validateProvider({...config,providerInventory:{...config.providerInventory,founderGatedPlannedWorkers:[]}}));
});
test('requires complete positive TAP result', () => {
  assert.deepEqual(parseTestSummary('# tests 3\n# pass 3\n# fail 0\n# skipped 0\n# todo 0\n'),{tests:3,passed:3,failed:0,skipped:0,todo:0});
  assert.throws(()=>parseTestSummary('# tests 3\n# pass 3\n'));
});
