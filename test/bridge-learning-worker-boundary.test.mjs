import assert from 'node:assert/strict';import fs from 'node:fs';import test from 'node:test';
const worker=fs.readFileSync('worker/bridge-learning.ts','utf8');const store=fs.readFileSync('worker/bridge-learning-store.ts','utf8');const router=fs.readFileSync('worker/index.ts','utf8');
test('tutor route is authenticated and separately rollout gated',()=>{assert.match(router,/api\/bridge\/learning\/teach/);assert.match(worker,/principal\.kind!=='user'/);assert.match(worker,/BRIDGE_LEARNING_ROLLOUT/);});
test('server proves participant membership and revocation before teaching',()=>{assert.match(store,/teen_user_id\.eq/);assert.match(store,/parent_user_id\.eq/);assert.match(store,/revoked_at/);assert.match(store,/expires_at/);});
test('model context is minimized to the active learning turn',()=>{assert.match(worker,/subject:session\.subject,topic:session\.topic,currentTurn:message/);assert.match(worker,/Never request or infer private journal/);const payload=worker.match(/content:JSON\.stringify\(\{([^}]+)\}\)/);assert.ok(payload);assert.deepEqual(payload[1].split(',').map(field=>field.split(':')[0].trim()),['subject','topic','currentTurn','previousStrategyKey']);assert.deepEqual([...store.matchAll(/\/rest\/v1\/([a-z_]+)/g)].map(m=>m[1]).sort(),['bridge_learning_sessions','parent_links']);});

test('service-role tutor lookup revalidates active parent authority',()=>{assert.match(store,/parent_links/);assert.match(store,/status=eq\.active/);assert.match(store,/is_active=eq\.true/);assert.match(store,/parent_link_id/);});
test('invited and terminal sessions cannot reach tutor',()=>{assert.match(store,/working_together/);assert.doesNotMatch(store,/\['invited'/);assert.match(store,/teach_back/);});

test('tutor output is schema validated and extra model fields are not reflected',()=>{assert.match(worker,/validTutorOutput/);assert.match(worker,/typeof v\.needsOutsideHelp==='boolean'/);assert.match(worker,/reply:parsed\.reply\.trim\(\),strategyKey:parsed\.strategyKey\.trim\(\),needsOutsideHelp:parsed\.needsOutsideHelp/);assert.doesNotMatch(worker,/json\(\{\.\.\.parsed/);});

test('tutor rechecks authorization after generation before returning content',()=>{const generation=worker.indexOf('await fetch(\'https://api.openai.com');const recheck=worker.indexOf('await store.fetchAuthorizedSession',generation);assert.ok(generation>=0&&recheck>generation&&recheck<worker.indexOf('reply:parsed.reply.trim()'));});
test('null and array request bodies are rejected',()=>assert.match(worker,/!body\|\|typeof body!==\x27object\x27\|\|Array\.isArray\(body\)/));

test('tutor returns controlled provider errors and still denies revoked access', async (t) => {
  const { stripTypeScriptTypes } = await import('node:module');
  const fixtureSource = worker.replace(/^import .*;\r?\n/gm, '');
  const instantiate = new Function('fetch', 'getModels', 'createBridgeLearningStore',
    stripTypeScriptTypes(fixtureSource).replace('export async function', 'async function') +
    '\nreturn handleBridgeLearningTeach;');
  const session = { parent_link_id: 'test-link', subject: 'Math', topic: 'Fractions' };
  const valid = () => Response.json({
    choices: [{ message: { content: JSON.stringify({
      reply: 'Try one half.', strategyKey: 'example', needsOutsideHelp: false,
    }) } }],
  });
  const cases = [
    ['network rejection', async () => { throw new Error('network down'); }, false, 502, 'tutor unavailable'],
    ['malformed provider envelope', async () => new Response('not JSON'), false, 502, 'invalid tutor response'],
    ['valid response', async () => valid(), false, 200, null],
    ['consent revoked during generation', async () => valid(), true, 403, 'learning session no longer available'],
  ];
  for (const [name, provider, revoked, status, error] of cases) {
    await t.test(name, async () => {
      let reads = 0;
      const handler = instantiate(provider, () => ({ chat: 'fixture-model' }), () => ({
        fetchAuthorizedSession: async () => (++reads === 2 && revoked ? null : session),
      }));
      const response = await handler(new Request('https://fixture.invalid/teach', {
        method: 'POST',
        body: JSON.stringify({ sessionId: 'fixture', message: 'How do halves work?' }),
      }), { BRIDGE_LEARNING_ROLLOUT: 'enabled', OPENAI_API_KEY: 'fixture-only' },
      { kind: 'user', userId: 'fixture-user' }, {});
      assert.equal(response.status, status);
      const result = await response.json();
      if (error) {
        assert.deepEqual(result, { error });
      } else {
        assert.equal(result.reply, 'Try one half.');
      }
    });
  }
});
