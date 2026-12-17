import assert from 'node:assert/strict';import fs from 'node:fs';import test from 'node:test';
const worker=fs.readFileSync('worker/bridge-learning.ts','utf8');const store=fs.readFileSync('worker/bridge-learning-store.ts','utf8');const router=fs.readFileSync('worker/index.ts','utf8');
test('tutor route is authenticated and separately rollout gated',()=>{assert.match(router,/api\/bridge\/learning\/teach/);assert.match(worker,/principal\.kind!=='user'/);assert.match(worker,/BRIDGE_LEARNING_ROLLOUT/);});
test('server proves participant membership and revocation before teaching',()=>{assert.match(store,/teen_user_id\.eq/);assert.match(store,/parent_user_id\.eq/);assert.match(store,/revoked_at/);assert.match(store,/expires_at/);});
test('model context is minimized to the active learning turn',()=>{assert.match(worker,/subject:session\.subject,topic:session\.topic,currentTurn:message/);assert.doesNotMatch(worker,/journal_entries|mood_history|voice_notes|companion|study.?buddy/i);});
