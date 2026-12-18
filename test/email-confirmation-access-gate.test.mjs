import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const bootstrap = read('src/services/auth/postAuthBootstrap.ts');
const context = read('src/context/VerificationContext.tsx');
const signup = read('app/(auth)/signup.tsx');
const login = read('app/(auth)/login.tsx');
const entry = read('app/index.tsx');
const notificationBootstrap = read('src/components/shared/NotificationBootstrap.tsx');

test('login promises email-only credentials, matching the actual provider call', () => {
  assert.match(login, /placeholder="Email address"/);
  assert.doesNotMatch(login, /Phone number, username or email/);
  assert.match(login, /auth\.signInWithPassword\(\{ email: e, password: p \}\)/);
});

test('post-auth routing requires authoritative Supabase email confirmation first', () => {
  const sessionCheck = bootstrap.indexOf('const user = data.session?.user');
  const serverRead = bootstrap.indexOf('await supabase.auth.getUser()');
  const emailGate = bootstrap.indexOf('if (!authoritativeAuth.user.email_confirmed_at)');
  const founder = bootstrap.indexOf('await getCurrentFounderProfileForRouting()');
  const welcome = bootstrap.indexOf('void ensureWelcomeEmail()');
  assert.ok(sessionCheck >= 0 && serverRead > sessionCheck);
  assert.ok(emailGate > serverRead && founder > emailGate && welcome > emailGate);
  assert.match(bootstrap, /authoritativeAuth\.user\.id !== user\.id/);
  assert.match(bootstrap, /Confirm your email before signing in/);
});

test('restored and auth-event sessions remain locked until email confirmation', () => {
  const gates = context.match(/const permanentSession = Boolean\(session && !session\.user\.is_anonymous && session\.user\.email_confirmed_at\);/g) ?? [];
  assert.equal(gates.length, 3, 'initial read, error fallback and auth event must share the guard');
  const guardedSessionWrites = context.match(/setSession\(permanentSession \? session : null\)/g) ?? [];
  assert.equal(guardedSessionWrites.length, 4, 'unconfirmed sessions must not be exposed as authenticated context');
});

test('signup and login cannot navigate past canonical guarded bootstrap', () => {
  assert.match(signup, /const bootstrap = await fetchPostAuthBootstrap\(preferredSide\);[\s\S]*?router\.replace\(bootstrap\.nextRoute/);
  assert.match(login, /const bootstrap = await fetchPostAuthBootstrap\(preferredSide\);[\s\S]*?router\.replace\(bootstrap\.nextRoute/);
});

test('session restoration runs server-verified bootstrap before private profile hydration', () => {
  assert.match(entry, /await bootstrapModule\.fetchPostAuthBootstrap\(buildSide\)/);
  assert.doesNotMatch(entry, /profileModule\.hydrateAccountProfile/);
  assert.doesNotMatch(entry, /import\('@\/features\/identity\/accountProfile'\)/);
});

test('native push registration stays behind the provider-confirmed-email gate', () => {
  const sessionRead = notificationBootstrap.indexOf('await supabase.auth.getSession()');
  const providerRead = notificationBootstrap.indexOf('await supabase.auth.getUser()');
  const tokenRegistration = notificationBootstrap.indexOf('await registerForPushNotificationsAsync()');
  assert.ok(sessionRead >= 0 && providerRead > sessionRead && tokenRegistration > providerRead);
  assert.match(notificationBootstrap, /identity\.user\.id !== session\.user\.id/);
  assert.match(notificationBootstrap, /!identity\.user\.email_confirmed_at/);
  assert.match(notificationBootstrap, /!session\.user\.is_anonymous && session\.user\.email_confirmed_at/);
});

test('email code login never enrolls and keeps confirmation gate', () => {
  assert.match(login, /signInWithOtp\(\{ email: e, options: \{ shouldCreateUser: false \} \}\)/);
  assert.match(login, /verifyOtp\(\{ email: e, token, type: 'email' \}\)/);
  assert.match(login, /is_anonymous \|\| !data\.session\.user\.email_confirmed_at/);
  assert.doesNotMatch(login, /shouldCreateUser: true/);
});

test('OTP request keeps identical feedback and logs only a fixed dev transport message', async (t) => {
  const start = login.indexOf('async function handleRequestCode()');
  const end = login.indexOf('async function handleVerifyCode()', start);
  assert.ok(start >= 0 && end > start);
  const build = new Function(
    'loading', 'email', 'setError', 'setCodeFeedback', 'getSupabase',
    'setLoading', 'shakeCard', '__DEV__', 'console',
    login.slice(start, end) + '\nreturn handleRequestCode;',
  );
  for (const dev of [false, true]) {
    for (const outcome of ['accepted', 'provider-error', 'transport-error']) {
      await t.test(`${dev ? 'development' : 'production'}: ${outcome}`, async () => {
        const feedback = [], warnings = [], loading = [], errors = [], requests = [];
        const privateDetail = 'synthetic provider failure detail';
        const request = build(false, ' fixture@example.invalid ', (v) => errors.push(v),
          (v) => feedback.push(v), () => ({ auth: { async signInWithOtp(input) {
            requests.push(input);
            if (outcome === 'transport-error') throw new Error(privateDetail);
            return { error: outcome === 'provider-error' ? new Error(privateDetail) : null };
          } } }), (v) => loading.push(v), () => assert.fail('unexpected validation error'),
          dev, { warn: (...args) => warnings.push(args) });
        await request();
        assert.deepEqual(requests, [{ email: 'fixture@example.invalid', options: { shouldCreateUser: false } }]);
        assert.deepEqual(errors, ['']);
        assert.deepEqual(feedback, ['', 'If this address has an account, a sign-in code may arrive. Check spam too.']);
        assert.deepEqual(loading, [true, false]);
        assert.deepEqual(warnings, dev && outcome === 'transport-error' ? [['[auth] OTP request transport failed']] : []);
      });
    }
  }
});
