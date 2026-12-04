import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const migration = read('supabase/migrations/20261202190500_block_open_bip_author.sql');
const repository = read('src/features/circle/circleRepository.ts');
const screen = read('app/(teen)/circle/feed-v2.tsx');
const support = read('public/support/index.html');
const deletion = read('public/account-deletion/index.html');
const safetyScanMigration = read('supabase/migrations/20260619_safety_scan.sql');

test('Open Bip blocking resolves private identity only inside Postgres', () => {
  assert.match(migration, /create or replace function public\.block_public_circle_author_from_post/);
  const feedStart = migration.indexOf('create or replace function public.get_public_circle_feed');
  const feedBody = migration.slice(feedStart);
  assert.match(feedBody, /left join public.circle_profiles cp\\s+on cp\\.user_id = p\\.user_id/i);
  assert.match(feedBody, /select\\s+p\\.id,\\s+cp\\.public_id,/s);
  assert.doesNotMatch(feedBody, /select\\s+p\\.id,\\s+p\\.user_id,/s);
  assert.match(migration, /security definer/i);
  assert.match(migration, /select p\.user_id\s+into v_blocked\s+from public\.public_circle_posts p/i);
  assert.match(migration, /if v_blocked = v_user/i);
  assert.match(migration, /insert into public\.blocked_users \(user_id, blocked_id\)/i);
  assert.match(migration, /on conflict \(user_id, blocked_id\) do nothing/i);
  assert.match(migration, /revoke all on function public\.block_public_circle_author_from_post\(bigint\) from public, anon/i);
  assert.match(migration, /grant execute on function public\.block_public_circle_author_from_post\(bigint\) to authenticated/i);

  assert.match(repository, /rpc\('block_public_circle_author_from_post'/);
  assert.doesNotMatch(repository, /blocked_id\s*:/);
  assert.doesNotMatch(screen, /blocked_id\s*:/);
});

test('canonical Open Bip feed removes blocked relationships below the UI boundary', () => {
  assert.match(migration, /create or replace function public\.get_public_circle_feed/);
  assert.match(migration, /from public\.blocked_users b/i);
  assert.match(migration, /b\.user_id = v_user and b\.blocked_id = p\.user_id/i);
  assert.match(migration, /b\.user_id = p\.user_id and b\.blocked_id = v_user/i);
  assert.match(migration, /p\.safety_flagged is false/i);

  assert.match(screen, /Block account/);
  assert.match(screen, /blockPublicCircleAuthor\(item\.id\)/);
  assert.match(screen, /accessibilityLabel="Circle safety options"/);
  assert.match(screen, /setItems\(current => current\.filter\(post => post\.id !== itemId\)\)/);
});

test('store-facing UGC safety contract keeps reporting, filtering, and public support discoverable', () => {
  assert.match(screen, /reportPublicCirclePost\(item\.id\)/);
  assert.match(safetyScanMigration, /CREATE TRIGGER safety_scan_public_circle/i);
  assert.match(safetyScanMigration, /AFTER INSERT ON public\.public_circle_posts/i);
  assert.match(support, /href="mailto:support@sekretbip\.net"/i);
  assert.match(support, /contact Se'kret Bip support without signing in/i);
  assert.match(support, /privacy-and-safety/i);
});

test('Google Play deletion resource supports an off-app account deletion request', () => {
  assert.match(deletion, /Delete your account/i);
  assert.match(deletion, /request deletion of your Se'kret Bip account and associated account data/i);
  assert.match(deletion, /even if you no longer have the app installed/i);
  assert.match(deletion, /mailto:support@sekretbip\.net\?subject=/i);
  assert.match(deletion, /Se'kret Bip account deletion request/i);
  assert.match(deletion, /If you can still sign in, you can also start account deletion from account settings/i);
  assert.match(deletion, /\/support\//i);
  assert.match(deletion, /\/privacy-and-safety\//i);
});
