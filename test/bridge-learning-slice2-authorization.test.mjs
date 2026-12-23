import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const migration=fs.readFileSync('supabase/migrations/20261217013000_bridge_learning_slice2.sql','utf8');
const service=fs.readFileSync('src/services/bridgeLearningService.ts','utf8');

test('Bridge Learning is participant-scoped and active-link gated',()=>{
  assert.match(migration,/enable row level security/i);
  assert.match(migration,/auth\.uid\(\) in \(teen_user_id, parent_user_id\)/i);
  assert.match(migration,/pl\.status = 'active'/i);
  assert.match(migration,/pl\.is_active = true/i);
  assert.match(migration,/revoked_at is null/i);
});
test('Bridge Learning mutations stay RPC-only',()=>{
  assert.match(migration,/create_bridge_learning_session/i);
  assert.match(migration,/revoke_bridge_learning_session/i);
  assert.doesNotMatch(service,/\.insert\(|\.update\(|\.delete\(/i);
  assert.match(service,/\.rpc\('create_bridge_learning_session'/i);
});
test('Bridge Learning remains fail-closed to private study data',()=>{
  assert.match(migration,/Never stores private Study Buddy history, journals, companion chats/i);
  assert.doesNotMatch(service,/journal_entries|mood_history|voice_notes|companion/i);
});

test('recipient must explicitly accept an invited session',()=>{assert.match(migration,/accept_bridge_learning_session/);assert.match(migration,/s\.state='invited'/);assert.match(migration,/s\.initiated_by='teen'.*v_user_id=s\.parent_user_id/s);assert.match(migration,/s\.initiated_by='parent'.*v_user_id=s\.teen_user_id/s);assert.match(migration,/state='working_together'/);});
