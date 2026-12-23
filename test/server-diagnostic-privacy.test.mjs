import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const targets = [
  ['supabase/functions/account-delete/index.ts', 'ACCOUNT_DELETE_RECEIPT_COMPLETION_FAILED'],
  ['worker/audit/persist-event.ts', 'AUDIT_EVENT_PERSIST_FAILED'],
  ['worker/email-router.ts', 'BIP_EMAIL_RECEIVED'],
  ['worker/voice-providers.ts', 'VOICE_PROVIDER_PRIMARY_FAILED'],
];

for (const [path, event] of targets) {
  test(path + ' retains fixed diagnostic without private metadata', () => {
    const source = fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    const logs = source.split('\n').filter(line => /console\.(error|log)\(/.test(line));
    assert.equal(logs.length, 1);
    assert.match(logs[0], /^\s*console\.(error|log)\('[A-Z][A-Z0-9_]{2,100}'\);\s*$/);
    assert.ok(logs[0].includes("'" + event + "'"));
  });
}
test('email forwarding retains routing headers and delivery while excluding mail metadata from logs', () => {
  const source = fs.readFileSync(new URL('../worker/email-router.ts', import.meta.url), 'utf8');
  assert.match(source, /forwardingHeaders\.set\('X-Bip-Original-Sender', sender\)/);
  assert.match(source, /forwardingHeaders\.set\('X-Bip-Original-Recipient', originalRecipient\)/);
  assert.match(source, /await message\.forward\(DESTINATION_EMAIL, forwardingHeaders\)/);
  assert.doesNotMatch(source, /message\.headers\.get\('subject'\)/);
});
