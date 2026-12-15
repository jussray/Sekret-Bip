import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../supabase/functions/parent-link-create/index.ts', import.meta.url), 'utf8');
const executable = stripTypeScriptTypes(source.replace(/^import .*;\n/gm, ''));

async function invoke({ transport, email = 'parent@example.test', configured = true, anonymous = false, rawBody }) {
  let handler;
  const logs = [];
  let attempts = 0;
  let lookups = 0;
  const query = {
    select() { return this; }, eq() { return this; }, gt() { return this; },
    order() { return this; }, limit() { return this; },
    async maybeSingle() {
      lookups++;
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
  const response = await handler(new Request('https://example.test/parent-link-create', { method: 'POST', headers: { authorization: 'Bearer fixture' }, body: rawBody ?? JSON.stringify(email ? { parentEmail: email } : {}) }));
  return { status: response.status, body: await response.json(), logs, attempts, lookups };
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

test('valid non-object JSON is rejected before invite lookup or email delivery', async () => {
  for (const payload of [null, [], 42, true, 'invalid']) {
    const r = await invoke({ rawBody: JSON.stringify(payload), transport: async () => { throw new Error('unexpected call'); } });
    assert.equal(r.status, 400);
    assert.deepEqual(r.body, { error: 'invalid_request_body' });
    assert.equal(r.attempts, 0);
    assert.equal(r.lookups, 0);
  }
});

test('malformed nonempty JSON cannot create an invite or call email delivery', async () => {
  for (const rawBody of ['{', '{"parentEmail":', '{"parentEmail":"parent@example.test",}']) {
    const r = await invoke({ rawBody, transport: async () => { throw new Error('unexpected call'); } });
    assert.equal(r.status, 400);
    assert.deepEqual(r.body, { error: 'invalid_request_body' });
    assert.equal(r.attempts, 0);
    assert.equal(r.lookups, 0);
  }
});

test('empty request body remains a manual-only invite', async () => {
  const r = await invoke({ rawBody: '', transport: async () => { throw new Error('unexpected call'); } });
  assert.equal(r.status, 200);
  assert.equal(r.body.email.status, 'not_requested');
  assert.equal(r.attempts, 0);
});
