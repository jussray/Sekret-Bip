import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const binding = readFileSync(new URL('../SITES.md', import.meta.url), 'utf8');
const currentOrigin = 'https://sekret-bip-audit.jussco.chatgpt.site';
const retiredOrigin = 'https://sekret-bip-audit.p9s5nbwqyt.chatgpt.site';

function frontmatterUrl(key) {
  const match = binding.match(new RegExp(`^${key}:\\s*(https://\\S+)\\s*import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

, 'm'));
  assert.ok(match, `missing ${key}`);
  return new URL(match[1]);
}

test('ChatGPT Sites binding points at the currently live audit mirror', () => {
  const siteOrigin = frontmatterUrl('site_origin');
  const siteUrl = frontmatterUrl('chatgpt_site_url');
  assert.equal(siteOrigin.origin, currentOrigin);
  assert.equal(siteUrl.origin, currentOrigin);
  assert.notEqual(siteOrigin.origin, retiredOrigin);
  assert.notEqual(siteUrl.origin, retiredOrigin);
  assert.match(binding, /last_verified:\s*"2026-12-13"/);
});

test('audit mirror remains observer-only and continuity stays fail-closed', () => {
  assert.match(binding, /site_role:\s*audit-mirror/);
  assert.match(binding, /continuity_status:\s*UNKNOWN/);
  assert.match(binding, /The Site does not become the production app/);
});

test('public origin readback does not imply deployed FCR registration', () => {
  assert.match(binding, /The matching Founder Control Room bridge update is pending in \[FCR #1356\]/);
  assert.match(binding, /A reachable mirror does not prove that FCR has merged or deployed its registration/);
});
