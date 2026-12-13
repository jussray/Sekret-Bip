import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

test('legacy detail deep links return to the verified feed without local post data or fake writes', () => {
  const detail = source('app/(parent)/circle/[id].tsx');
  assert.match(detail, /<Redirect href="\/\(parent\)\/circle\/feed"/u);
  assert.doesNotMatch(detail, /useAppContext|SEED_POSTS|setSavedToPages|reactToParentPost|useLocalSearchParams/u);
});

test('canonical feed preserves guardian gating, redacted RPCs and no seeded posts', () => {
  const feed = source('app/(parent)/circle/feed.tsx');
  assert.match(feed, /if \(!verified\)[\s\S]*?return;[\s\S]*?await loadParentCommunityFeed\(/u);
  assert.match(feed, /isGuardianVerified\(verificationState\)/u);
  assert.match(feed, /allowSeedPosts=\{false\}/u);
  assert.match(feed, /await replyToParentCommunityPost\(postId, body\)/u);
  assert.match(feed, /await reactToParentCommunityPost\(postId, reaction\)/u);
});
