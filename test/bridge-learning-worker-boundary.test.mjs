import assert from 'node:assert/strict';import fs from 'node:fs';import test from 'node:test';
const worker=fs.readFileSync('worker/bridge-learning.ts','utf8');const store=fs.readFileSync('worker/bridge-learning-store.ts','utf8');const router=fs.readFileSync('worker/index.ts','utf8');
test('tutor route is authenticated and separately rollout gated',()=>{assert.match(router,/api\/bridge\/learning\/teach/);assert.match(worker,/principal\.kind!=='user'/);assert.match(worker,/BRIDGE_LEARNING_ROLLOUT/);});
test('server proves participant membership and revocation before teaching',()=>{assert.match(store,/teen_user_id\.eq/);assert.match(store,/parent_user_id\.eq/);assert.match(store,/revoked_at/);assert.match(store,/expires_at/);});
test('model context is minimized to the active learning turn',()=>{assert.match(worker,/subject:session\.subject,topic:session\.topic,currentTurn:message/);assert.match(worker,/Never request or infer private journal/);const payload=worker.match(/content:JSON\.stringify\(\{([^}]+)\}\)/);assert.ok(payload);assert.deepEqual(payload[1].split(',').map(field=>field.split(':')[0].trim()),['subject','topic','currentTurn','previousStrategyKey']);assert.deepEqual([...store.matchAll(/\/rest\/v1\/([a-z_]+)/g)].map(m=>m[1]).sort(),['bridge_learning_rollout','bridge_learning_sessions','parent_links']);});

test('service-role tutor lookup revalidates active parent authority',()=>{assert.match(store,/parent_links/);assert.match(store,/status=eq\.active/);assert.match(store,/is_active=eq\.true/);assert.match(store,/parent_link_id/);});
test('invited and terminal sessions cannot reach tutor',()=>{assert.match(store,/working_together/);assert.doesNotMatch(store,/\['invited'/);assert.match(store,/teach_back/);});

test('tutor output is schema validated and extra model fields are not reflected',()=>{assert.match(worker,/validTutorOutput/);assert.match(worker,/typeof v\.needsOutsideHelp==='boolean'/);assert.match(worker,/reply:parsed\.reply\.trim\(\),strategyKey:parsed\.strategyKey\.trim\(\),needsOutsideHelp:parsed\.needsOutsideHelp/);assert.doesNotMatch(worker,/json\(\{\.\.\.parsed/);});

test('tutor rechecks authorization after generation before returning content',()=>{const generation=worker.indexOf('await fetch(\'https://api.openai.com');const recheck=worker.indexOf('await store.fetchAuthorizedSession',generation);assert.ok(generation>=0&&recheck>generation&&recheck<worker.indexOf('reply:parsed.reply.trim()'));});
test('null and array request bodies are rejected',()=>assert.match(worker,/!body\|\|typeof body!==\x27object\x27\|\|Array\.isArray\(body\)/));

test('moderation denies unavailable or flagged results',()=>{
 assert.match(worker,/if\(!response\.ok\)return false/);
 assert.match(worker,/flagged===false/);
 assert.match(worker,/catch \{return false;\}/);
});
test('input and output screening precede delivery and final consent check',()=>{
 const input=worker.indexOf('await passesSafetyScreen(env.OPENAI_API_KEY,JSON.stringify');
 const generation=worker.indexOf("await fetch('https://api.openai.com/v1/chat/completions'");
 const output=worker.indexOf('await passesSafetyScreen(env.OPENAI_API_KEY,parsed.reply)');
 const consent=worker.indexOf('const finalSession=await store.fetchAuthorizedSession');
 const delivery=worker.indexOf('reply:parsed.reply.trim()');
 assert.ok(input>=0&&input<generation&&generation<output&&output<consent&&consent<delivery);
});

test('Tutor catches are classified as explicit failures, never unreviewed success',async()=>{
 const {auditFailureTruth}=await import('../scripts/audit-failure-truth.mjs');
 const findings=auditFailureTruth().filter(f=>f.path==='worker/bridge-learning.ts');
 assert.ok(findings.length>=3);
 assert.deepEqual(findings.filter(f=>['needs-review','suspicious-success'].includes(f.classification)),[]);
});

test('provider errors never release unscreened or revoked tutor responses', async (t) => {
  const { stripTypeScriptTypes } = await import('node:module');
  // Run the checked-in handler with only its model and storage dependencies stubbed.
  const source = worker.replace(/^import .*;\r?\n/gm, '');
  const instantiate = new Function('fetch', 'getModels', 'createBridgeLearningStore',
    stripTypeScriptTypes(source).replace('export async function', 'async function') +
    '\nreturn handleBridgeLearningTeach;');
  const session = { parent_link_id: 'test-link', subject: 'Math', topic: 'Fractions' };
  const valid = () => Response.json({ choices: [{ message: { content: JSON.stringify({
    reply: 'Try one half.', strategyKey: 'example', needsOutsideHelp: false,
  }) } }] });
  const cases = [
    { name: 'network rejection', generation: 'reject', status: 502, error: 'tutor unavailable', calls: ['input', 'chat'] },
    { name: 'malformed envelope', generation: 'malformed', status: 502, error: 'invalid tutor response', calls: ['input', 'chat'] },
    { name: 'input flagged', flagged: 'input', status: 422, calls: ['input'] },
    { name: 'output flagged', flagged: 'output', status: 503, calls: ['input', 'chat', 'output'] },
    { name: 'consent revoked during generation', revokeAt: 2, status: 403, calls: ['input', 'chat'] },
    { name: 'consent revoked during output screening', revokeAt: 3, status: 403, calls: ['input', 'chat', 'output'] },
    { name: 'valid response', status: 200, calls: ['input', 'chat', 'output'] },
  ];
  for (const v of cases) {
    await t.test(v.name, async () => {
      const calls = [];
      let reads = 0;
      const provider = async (input) => {
        const path = new URL(input).pathname;
        if (path.endsWith('/moderations')) {
          const phase = calls.length === 0 ? 'input' : 'output';
          calls.push(phase);
          return Response.json({ results: [{ flagged: v.flagged === phase }] });
        }
        assert.equal(path, '/v1/chat/completions');
        calls.push('chat');
        if (v.generation === 'reject') throw new Error('fixture network down');
        return v.generation === 'malformed' ? new Response('not JSON') : valid();
      };
      const handler = instantiate(provider, () => ({ chat: 'fixture-model' }), () => ({
        fetchAuthorizedSession: async () => (++reads === v.revokeAt ? null : session),
      }));
      const response = await handler(new Request('https://fixture.invalid/teach', {
        method: 'POST',
        body: JSON.stringify({ sessionId: 'fixture', message: 'How do halves work?' }),
      }), { BRIDGE_LEARNING_ROLLOUT: 'enabled', OPENAI_API_KEY: 'fixture-only' },
      { kind: 'user', userId: 'fixture-user' }, {});
      assert.equal(response.status, v.status);
      assert.deepEqual(calls, v.calls);
      const result = await response.json();
      if (v.error) assert.deepEqual(result, { error: v.error });
      if (v.status === 200) assert.equal(result.reply, 'Try one half.');
      else assert.equal(Object.hasOwn(result, 'reply'), false);
    });
  }
});
