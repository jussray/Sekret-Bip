import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../supabase/functions/parent-link-create/index.ts', import.meta.url), 'utf8');
const executable = stripTypeScriptTypes(source.replace(/^import .*;\n/gm, ''));

async function invoke({ transport, email = 'parent@example.test', configured = true, anonymous = false }) {
  let handler;
  const logs = [];
  let attempts = 0;
  const query = {
    select() { return this; }, eq() { return this; }, gt() { return this; },
    order() { return this; }, limit() { return this; },
    async maybeSingle() {
      return { data: { id: 'fixture', invite_code: 'AB12CD34', expires_at: null, status: 'pending', is_active: true }, error: null };
    },
  };
  const env = { SUPABASE_URL: 'https://example.test', RESEND_API_KEY: configured ? 'synthetic-fixture' : undefined, PARENT_INVITE_FROM_EMAIL: 'invite@example.test' };
  runInNewContext(executable, {
    Deno: { env: { get: name => env[name] }, serve: fn => { handler = fn; } },
    createClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'synthetic-user', is_anonymous: anonymous } }, error: null }) }, from: () => query }),
    getSupabasePublishableKey: () => 'synthetic-fixture',
    fetch: async (...args) => { attempts++; return transport(...args); },
    Response, console: { error: (...args) => logs.push(args.join(' ')) },
  });
  const response = await handler(new Request('https://example.test/parent-link-create', { method: 'POST', headers: { authorization: 'Bearer fixture' }, body: JSON.stringify(email ? { parentEmail: email } : {}) }));
  return { status: response.status, body: await response.json(), logs, attempts };
}

test('network failure preserves the manual invite and does not expose transport details or retry', async () => {
  const r = await invoke({ transport: async () => { throw new Error('private provider detail'); } });
  assert.equal(r.status, 200);
  assert.equal(r.body.invite.invite_code, 'AB12CD34');
  assert.deepEqual(r.body.email, { status: 'failed', error_code: 'provider_transport_failed' });
  assert.equal(r.attempts, 1);
  assert.doesNotMatch(JSON.stringify([r.body, r.logs]), /private provider detail|parent@example\.test/);
});

test('provider rejection preserves manual invite', async () => {
  const r = await invoke({ transport: async () => new Response('{}', { status: 429 }) });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.email, { status: 'failed', error_code: 'provider_rejected' });
  assert.equal(r.body.invite.invite_code, 'AB12CD34');
});

test('successful delivery stays sent', async () => {
  const r = await invoke({ transport: async () => new Response('{}', { status: 200 }) });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.email, { status: 'sent', error_code: null });
});

test('unconfigured email and manual-only paths do not call the provider', async () => {
  const transport = async () => { throw new Error('unexpected call'); };
  const missing = await invoke({ transport, configured: false });
  assert.equal(missing.status, 200);
  assert.equal(missing.body.email.error_code, 'email_not_configured');
  assert.equal(missing.attempts, 0);
  const manual = await invoke({ transport, email: null });
  assert.equal(manual.status, 200);
  assert.equal(manual.body.email.status, 'not_requested');
  assert.equal(manual.attempts, 0);
});

test('anonymous accounts remain denied before delivery', async () => {
  const r = await invoke({ transport: async () => { throw new Error('unexpected call'); }, anonymous: true });
  assert.equal(r.status, 403);
  assert.equal(r.attempts, 0);
});
