import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8');

test('reply transport strips untrusted sharing flags without mutating the caller', () => {
  const source = read('src/services/backend/sekretClient.ts');
  const match = source.match(/sendReply\(input: CompanionReplyRequest\): Promise<WorkerResult<CompanionReplyData>> \{([\s\S]*?)\n  \},/);
  assert.ok(match);
  const send = new Function('input', 'postJson', match[1].replace('postJson<CompanionReplyData>', 'postJson'));
  for (const input of [{ userText: 'hello', parentSharingEnabled: true }, { userText: 'hello', parentSharingEnabled: false }, { userText: 'hello' }]) {
    const original = { ...input };
    const result = send(input, (path, body) => ({ path, body }));
    assert.equal(result.path, '/api/sekret/reply');
    assert.deepEqual(result.body, { userText: 'hello' });
    assert.deepEqual(input, original);
  }
});

test('legacy profile and local reply paths never derive guardian authority', () => {
  assert.doesNotMatch(read('src/utils/api.ts'), /parentSharingEnabled:\s*profileSide\s*===/);
  const local = read('src/utils/sekretCompanionReply.ts').split('export function getSekretCompanionReply(')[1];
  assert.doesNotMatch(local, /parentShareSummary:/);
  assert.match(local, /trusted adult right now or call emergency help/);
  assert.match(read('src/utils/api.ts'), /parentShareSummary: null/);
});

test('explicit Bridge shares retain their separate owned-request handler', () => {
  const source = read('worker/bridge-summary.ts');
  assert.match(source, /requireUser\(principal\)/);
  assert.match(source, /fetchOwnedRequest\(requestId, userId\)/);
  assert.match(source, /requestIsUsable\(shareRequest\)/);
});
test('generic worker ignores a caller flag and never returns a model-supplied guardian summary', () => {
  const source = read('worker/sekret-reply.ts');
  const handler = source.split('async function handleReply(')[1];
  assert.match(handler, /const parentSharingEnabled = false;/);
  assert.match(handler, /crisisReply\(characterId, parentSharingEnabled\)/);
  assert.doesNotMatch(handler, /parentShareSummary:\s*typeof parsed\.parentShareSummary/);
});
