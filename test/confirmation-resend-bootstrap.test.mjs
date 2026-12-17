import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { createConfirmationResend } from '../src/features/auth/confirmationResend.mjs';

// Execute the actual routing module with isolated provider doubles. No network,
// real account, mail, or browser session is created by this regression.
test('accepted resend cannot grant entry; provider confirmation permits guarded onboarding', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'bip-confirmation-bootstrap-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fixturePath = join(dir, 'provider.mjs');
  const bootstrapPath = join(dir, 'bootstrap.mjs');
  await writeFile(fixturePath, `
    export const state = { confirmed: false, consent: false, onboarded: false, effects: [], requests: [] };
    const user = { id: 'synthetic-account', is_anonymous: false, email_confirmed_at: null };
    export const auth = {
      async getSession() { return { data: { session: { user } }, error: null }; },
      async getUser() { return { data: { user: { ...user, email_confirmed_at: state.confirmed ? '2026-01-01T00:00:00Z' : null } }, error: null }; },
      async resend(input) { state.requests.push(input); return { error: null }; },
    };
    export function getSupabase() { return { auth }; }
    export default { async getItem() { return null; }, async setItem() { state.effects.push('persist-side'); } };
    export async function getCurrentFounderProfileForRouting() { state.effects.push('founder-check'); return null; }
    export function isFounderProfile() { return false; }
    export async function ensureWelcomeEmail() { state.effects.push('welcome'); }
    export async function hydrateAccountProfile(side) { state.effects.push('profile'); return { accountSide: side, onboardingComplete: state.onboarded }; }
    export const consentService = { async load() { state.effects.push('consent'); }, hasCompletedOnboarding() { return state.consent; } };
  `);
  const dependencies = [
    '@react-native-async-storage/async-storage',
    '@/features/identity/accountProfile',
    '@/services/founderAudit',
    '@/services/auth/welcomeEmail',
    '@/utils/supabase',
    '../../../services/consentService',
  ];
  let source = await readFile(new URL('../src/services/auth/postAuthBootstrap.ts', import.meta.url), 'utf8');
  for (const dependency of dependencies) {
    const specifier = `from '${dependency}'`;
    assert.ok(source.includes(specifier), `Update the isolated fixture for ${dependency}`);
    source = source.replace(specifier, "from './provider.mjs'");
  }
  await writeFile(bootstrapPath, stripTypeScriptTypes(source));
  const { state, auth } = await import(pathToFileURL(fixturePath).href);
  const { fetchPostAuthBootstrap } = await import(pathToFileURL(bootstrapPath).href);
  const resend = createConfirmationResend(() => 1000);

  await assert.rejects(fetchPostAuthBootstrap('teen'), /Confirm your email before signing in/);
  assert.deepEqual(state.effects, [], 'unconfirmed identity must not reach routing side effects');
  assert.equal(await resend.request('pending@example.invalid', email => auth.resend({ type: 'signup', email })), 'accepted');
  assert.deepEqual(state.requests, [{ type: 'signup', email: 'pending@example.invalid' }]);
  assert.equal(await resend.request('pending@example.invalid', email => auth.resend({ type: 'signup', email })), 'throttled');
  assert.equal(state.requests.length, 1);
  await assert.rejects(fetchPostAuthBootstrap('teen'), /Confirm your email before signing in/);
  assert.deepEqual(state.effects, [], 'provider acceptance of resend is not confirmation');

  state.confirmed = true; // Synthetic authoritative provider state, not a client flag.
  const confirmed = await fetchPostAuthBootstrap('teen');
  assert.equal(confirmed.userId, 'synthetic-account');
  assert.equal(confirmed.nextRoute, '/(onboarding)/consent?side=teen');
  assert.equal(confirmed.requiredConsentsComplete, false);
  state.consent = true;
  assert.equal((await fetchPostAuthBootstrap('teen')).nextRoute, '/(onboarding)/name');
  state.onboarded = true;
  assert.equal((await fetchPostAuthBootstrap('teen')).nextRoute, '/');
});
