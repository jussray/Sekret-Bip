import assert from 'node:assert/strict';
import test from 'node:test';
import { createBridgeLearningStore } from '../worker/bridge-learning-store.ts';
const env={SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fixture-only'};
const session={id:'s',parent_link_id:'l',teen_user_id:'t',parent_user_id:'p',subject:'Math',topic:'Fractions',state:'working_together',initiated_by:'teen',accepted_by:'p',accepted_at:'2026-01-01T00:00:00Z',revoked_at:null,expires_at:'2099-01-01T00:00:00Z'};
const link={id:'l',teen_user_id:'t',parent_user_id:'p',status:'active',is_active:true};
function store(s,l,enrollment=[{parent_link_id:'l'}]){return createBridgeLearningStore(env,async input=>Response.json(String(input).includes('/bridge_learning_rollout?')?enrollment:String(input).includes('/parent_links?')?l:s));}
test('accepted linked participant receives session',async()=>assert.deepEqual(await store([session],[link]).fetchAuthorizedSession('s','t'),session));
test('unrelated participant denied even if upstream returns row',async()=>assert.equal(await store([session],[link]).fetchAuthorizedSession('s','other'),null));
for(const state of ['invited','revoked','completed','expired'])test('denies '+state,async()=>assert.equal(await store([{...session,state}],[link]).fetchAuthorizedSession('s','t'),null));
test('revoked relationship denied',async()=>assert.equal(await store([session],[{...link,is_active:false}]).fetchAuthorizedSession('s','p'),null));
test('missing relationship denied',async()=>assert.equal(await store([session],[]).fetchAuthorizedSession('s','p'),null));
test('wrong relationship pair denied',async()=>assert.equal(await store([session],[{...link,parent_user_id:'other'}]).fetchAuthorizedSession('s','p'),null));
test('invalid expiry denied',async()=>assert.equal(await store([{...session,expires_at:'invalid'}],[link]).fetchAuthorizedSession('s','t'),null));

test('active state without explicit acceptance is denied',async()=>assert.equal(await store([{...session,accepted_at:null}],[link]).fetchAuthorizedSession('s','t'),null));
test('initiator cannot accept own invitation',async()=>assert.equal(await store([{...session,accepted_by:'t'}],[link]).fetchAuthorizedSession('s','t'),null));

test('removed enrollment denies tutor access',async()=>assert.equal(await store([session],[link],[]).fetchAuthorizedSession('s','t'),null));
test('wrong enrollment denies tutor access',async()=>assert.equal(await store([session],[link],[{parent_link_id:'other'}]).fetchAuthorizedSession('s','t'),null));
