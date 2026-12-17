import assert from 'node:assert/strict';import fs from 'node:fs';import test from 'node:test';
const worker=fs.readFileSync('worker/bridge-learning.ts','utf8');const store=fs.readFileSync('worker/bridge-learning-store.ts','utf8');const router=fs.readFileSync('worker/index.ts','utf8');
test('tutor route is authenticated and separately rollout gated',()=>{assert.match(router,/api\/bridge\/learning\/teach/);assert.match(worker,/principal\.kind!=='user'/);assert.match(worker,/BRIDGE_LEARNING_ROLLOUT/);});
test('server proves participant membership and revocation before teaching',()=>{assert.match(store,/teen_user_id\.eq/);assert.match(store,/parent_user_id\.eq/);assert.match(store,/revoked_at/);assert.match(store,/expires_at/);});
test('model context is minimized to the active learning turn',()=>{assert.match(worker,/subject:session\.subject,topic:session\.topic,currentTurn:message/);assert.doesNotMatch(worker,/journal_entries|mood_history|voice_notes|companion|study.?buddy/i);});

test('service-role tutor lookup revalidates active parent authority',()=>{assert.match(store,/parent_links/);assert.match(store,/status=eq\.active/);assert.match(store,/is_active=eq\.true/);assert.match(store,/parent_link_id/);});
test('invited and terminal sessions cannot reach tutor',()=>{assert.match(store,/working_together/);assert.doesNotMatch(store,/\['invited'/);assert.match(store,/teach_back/);});

test('tutor output is schema validated and extra model fields are not reflected',()=>{assert.match(worker,/validTutorOutput/);assert.match(worker,/typeof v\.needsOutsideHelp==='boolean'/);assert.match(worker,/reply:parsed\.reply\.trim\(\),strategyKey:parsed\.strategyKey\.trim\(\),needsOutsideHelp:parsed\.needsOutsideHelp/);assert.doesNotMatch(worker,/json\(\{\.\.\.parsed/);});
