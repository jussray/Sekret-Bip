import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {indexLocalMigrations} from '../scripts/audit-supabase-migration-versions.mjs';

const consumer='20260702_control_room_ux.sql';
const creator='20260702090000_control_room_release_health.sql';
const foundation='20260701020000_control_room_releases_foundation.sql';
const read = name => readFileSync(new URL('../supabase/migrations/'+name,import.meta.url));
const blob = bytes => createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
const table = sql => sql.match(/create table if not exists public\.control_room_releases \([\s\S]*?\n\);/)?.[0];

test('immutable old SQL exact blob hashes remain unchanged',()=>{
  assert.equal(blob(read(consumer)),'3cad99466b630d2c413256e1fbea89a63bab5b52');
  assert.equal(blob(read(creator)),'bd5ebfc23e82551db7fc94af5496ce6ccaa08bc1');
});
test('reproduces legacy observed dependency order and inserts exact earlier prerequisite',()=>{
  assert.deepEqual(indexLocalMigrations([creator,consumer]).map(x=>x.filename),[consumer,creator]);
  assert.deepEqual(indexLocalMigrations([creator,consumer,foundation]).map(x=>x.filename),[foundation,consumer,creator]);
  assert.match(read(consumer).toString(),/references public\.control_room_releases\(release_key\)/);
});
test('prerequisite creates the full exact canonical table including FK target uniqueness',()=>{
  assert.ok(table(read(creator).toString()));
  assert.equal(table(read(foundation).toString()),table(read(creator).toString()));
  assert.match(table(read(foundation).toString()),/release_key text not null unique/);
});
test('new table enables row security within transaction; no policy/grant/ledger mutation',()=>{
  const src=read(foundation).toString().replace(/^--.*$/gm,'').trim();
  assert.match(src,/^begin;[\s\S]*alter table public\.control_room_releases enable row level security;\s*commit;$/i);
  assert.doesNotMatch(src,/\b(grant|revoke|drop|delete|truncate|insert|update|create\s+policy|disable\s+row|migration_history)\b/i);
});
