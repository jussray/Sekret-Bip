import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = process.cwd();
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

const rootLayout = read('app/_layout.tsx');
const index = read('app/index.tsx');
const age = read('app/(onboarding)/age.tsx');
const login = read('app/(auth)/login.tsx');
const signup = read('app/(auth)/signup.tsx');
const consent = read('app/(onboarding)/consent.tsx');
const reflection = read('app/(onboarding)/reflection.tsx');
const parentSetup = read('app/(onboarding)/parent-setup.tsx');
const bootstrap = read('src/services/auth/postAuthBootstrap.ts');
const founderAudit = read('src/services/founderAudit.ts');
const ageAssurance = read('src/features/onboarding/ageAssurance.ts');
const compliance = read('src/utils/compliance.ts');
const localConsent = read('app/(auth)/consent.tsx');
const manifest = JSON.parse(read('.control-room/repository.manifest.json'));

test('splash and safe pre-auth onboarding routes are reachable before login', () => {
  assert.match(rootLayout, /PUBLIC_ONBOARDING_SEGMENTS/);
  assert.match(rootLayout, /'welcome'/);
  assert.match(rootLayout, /'age'/);
  assert.match(rootLayout, /const isPublicRoot = first === ''/);
  assert.match(rootLayout, /if \(session \|\| event !== 'SIGNED_OUT'\) return;/);
  assert.doesNotMatch(index, /if \(!user\) \{\s*router\.replace\('\/\(auth\)\/login'\)/);
  assert.match(index, /const publicEntrySide: AccountSide = selectedEntrySide \?\? previewSide \?\? buildSide \?\? userSide \?\? 'teen'/);
  assert.match(index, /router\.replace\(publicEntrySide === 'parent' \? '\/\(onboarding\)\/parent-splash' : '\/\(onboarding\)\/welcome'\)/);
  assert.match(index, /setSelectedEntrySide\(side\)/);
});

test('age and account side survive into permanent account creation', () => {
  assert.match(age, /\[AGE_ASSURANCE_STORAGE_KEYS\.bucket, ageDecision\.ageBucket\]/);
  assert.match(age, /\[ONBOARDING_SIDE_KEY, ageDecision\.nextSide\]/);
  assert.match(age, /router\.push\(decision\.nextRoute as never\)/);
  assert.match(ageAssurance, /\/\(auth\)\/signup\?side=teen/);
  assert.match(age, /ONBOARDING_SIDE_KEY, 'parent'/);
  assert.match(signup, /useLocalSearchParams<\{ side\?: string \}>/);
  assert.match(signup, /AsyncStorage\.setItem\(ONBOARDING_SIDE_KEY, preferredSide\)/);
});

test('login normalizes structured transport failures before rendering', () => {
  assert.match(login, /function authErrorMessage\(error: unknown\): string/);
  assert.match(login, /message\.includes\('failed to fetch'\)/);
  assert.match(login, /setError\(readableAuthError\(authErr\)\)/);
  assert.doesNotMatch(login, /setError\(authErr\.message\)/);
});

test('login and signup wait for the same post-auth fetch contract before routing', () => {
  const signInIndex = login.indexOf('signInWithPassword');
  const loginBootstrapIndex = login.indexOf('const bootstrap = await fetchPostAuthBootstrap', signInIndex);
  const loginRouteIndex = login.indexOf('router.replace(bootstrap.nextRoute', loginBootstrapIndex);
  assert.ok(signInIndex >= 0 && loginBootstrapIndex > signInIndex && loginRouteIndex > loginBootstrapIndex);

  const signUpIndex = signup.indexOf('sb.auth.signUp');
  const signupBootstrapIndex = signup.indexOf('const bootstrap = await fetchPostAuthBootstrap');
  assert.ok(signUpIndex >= 0 && signupBootstrapIndex >= 0);
  assert.match(signup, /await refreshVerification\(\)/);

  assert.match(bootstrap, /hydrateAccountProfile/);
  assert.match(bootstrap, /consentService\.load/);
  assert.match(bootstrap, /requiredConsentsComplete/);
  assert.match(bootstrap, /A permanent signed-in account is required/);
});

test('profile hydration failure preserves auth and fails closed through onboarding', () => {
  assert.match(bootstrap, /async function hydrateAccountProfileForRouting/);
  assert.match(
    bootstrap,
    /try \{\s*return await hydrateAccountProfile\(preferredSide\);\s*\} catch \{[\s\S]*return null;\s*\}/,
  );
  assert.match(
    bootstrap,
    /prehydratedProfile === undefined\s*\? await hydrateAccountProfileForRouting\(requestedSide\)/,
  );
  assert.match(bootstrap, /if \(!requiredConsentsComplete\) return `\/\(onboarding\)\/consent\?side=\$\{side\}`;/);
});

test('authorized founder login routes before public consent and onboarding gates', () => {
  const founderLookupIndex = bootstrap.indexOf('const founderProfile = await getCurrentFounderProfileForRouting()');
  const founderRouteIndex = bootstrap.indexOf("nextRoute: '/(dev)/control-room'");
  const profileHydrationIndex = bootstrap.indexOf('const profile = prehydratedProfile === undefined');
  const consentLoadIndex = bootstrap.indexOf('await consentService.load(user.id)');

  assert.match(bootstrap, /isFounderProfile\(founderProfile\)/);
  assert.ok(founderLookupIndex >= 0);
  assert.ok(founderRouteIndex > founderLookupIndex);
  assert.ok(profileHydrationIndex > founderRouteIndex);
  assert.ok(consentLoadIndex > founderRouteIndex);
  assert.match(bootstrap, /requiredConsentsComplete: false/);
});

test('restored founder session reaches private founder interface before public consent', () => {
  const bootstrappedRoute = index.indexOf('setPostAuthNextRoute(result.nextRoute)');
  const founderCheck = index.indexOf("if (postAuthNextRoute === '/(dev)/control-room')");
  const consentCheck = index.indexOf('if (!requiredConsentsComplete)');
  assert.ok(bootstrappedRoute > -1, 'root must retain the authorized bootstrap destination');
  assert.ok(founderCheck > bootstrappedRoute, 'root must consume the server-verified founder destination');
  assert.ok(consentCheck > founderCheck, 'founder routing must precede public onboarding consent');
  assert.match(index, /setPostAuthNextRoute\(null\)/, 'a new bootstrap must clear old routing authority');
  assert.match(index, /router\.replace\('\/\(dev\)\/control-room' as never\)/);
  assert.match(index, /if \(accountProfile\.accountSide === 'parent'\)/);
  assert.match(index, /verificationState === 'VERIFIED_TEEN'/);
});

test('founder routing distinguishes lookup failure from a verified non-founder', () => {
  assert.match(bootstrap, /getCurrentFounderProfileForRouting/);
  assert.doesNotMatch(bootstrap, /const founderProfile = await getCurrentFounderProfile\(\)/);
  assert.match(founderAudit, /export async function getCurrentFounderProfileForRouting/);
  assert.match(founderAudit, /const \{ data: authData, error: authError \} = await sb\.auth\.getUser\(\)/);
  assert.match(founderAudit, /if \(authError\) \{/);
  assert.match(founderAudit, /if \(error\) \{/);
  assert.match(founderAudit, /Signed in, but we could not verify your account access/);
});

test('required consent is explicit, persisted, and not inferred from navigation', () => {
  assert.match(consent, /accessibilityRole="checkbox"/);
  assert.match(consent, /I reviewed the Privacy Policy/);
  assert.match(consent, /I agree to the Terms of Service/);
  assert.match(consent, /consentService\.grant\(userId, 'privacyPolicy'\)/);
  assert.match(consent, /consentService\.grant\(userId, 'termsOfService'\)/);
  assert.match(consent, /if \(!consentService\.hasCompletedOnboarding\(\)\)/);
  assert.match(consent, /Nothing is recorded until you check both boxes and press Continue/);

  const effectRegion = consent.slice(consent.indexOf('useEffect'), consent.indexOf('async function openPolicy'));
  assert.doesNotMatch(effectRegion, /consentService\.grant/);
  assert.match(reflection, /fetchPostAuthBootstrap\('teen'\)/);
  assert.match(parentSetup, /fetchPostAuthBootstrap\('parent'\)/);
});

test('Control Room proof points to the real consent action', () => {
  const capability = manifest.capabilities.find(item => item.id === 'consent-audit-runtime-truth');
  const assertion = capability.usageAssertions.find(item => item.id === 'onboarding-requires-explicit-consent-action');
  assert.equal(assertion.path, 'app/(onboarding)/consent.tsx');
  assert.equal(assertion.marker, 'consentService.grant');
});

test('restored accounts re-accept versioned Terms and Privacy before private routing', () => {
  const founderGuard = index.indexOf("if (postAuthNextRoute === '/(dev)/control-room')");
  const localStatusCheck = index.indexOf('const compliance = await checkCompliance()');
  const ageGate = index.indexOf("if (compliance.status === 'needs_age_gate')");
  const renewedConsent = index.indexOf("if (compliance.status === 'needs_consent')");
  const accountConsentGate = index.indexOf('if (!requiredConsentsComplete)');
  const profileGate = index.indexOf('if (!accountProfile?.onboardingComplete)');

  assert.ok(founderGuard >= 0 && founderGuard < localStatusCheck, 'verified founder destination is preserved');
  assert.ok(ageGate > localStatusCheck && renewedConsent > ageGate, 'versioned consent follows age assurance');
  assert.ok(accountConsentGate > renewedConsent && profileGate > renewedConsent,
    'both app policy re-consent and persisted account onboarding consent must be completed');

  assert.match(index, /if \(compliance\.status === 'needs_consent'\) \{/);
  assert.match(index, /encodeURIComponent\(compliance\.dob\)/);
  assert.match(index, /encodeURIComponent\(compliance\.accountType\)/);
  assert.match(index, /router\.replace\(`\/\(auth\)\/consent\?dob=\$\{dob\}&accountType=\$\{accountType\}&reConsent=true` as never\)/);
  assert.match(compliance, /status: 'needs_consent'; dob: string; accountType: string; reConsent: boolean/);
  assert.match(localConsent, /const isReConsent = reConsent === 'true'/);
  assert.match(localConsent, /\['compliance_tos_version',\s*TOS_VERSION\]/);
  assert.match(localConsent, /\['compliance_privacy_version',\s*PRIVACY_VERSION\]/);
});


test('verification outage retains only confirmed permanent sessions and clears verification authority', () => {
  const source = read('src/context/VerificationContext.tsx');
  const initial = read('src/services/verificationState.ts');
  const restoreStart = source.indexOf('const session = sessionData.session;');
  const restoreEnd = source.indexOf('// A genuine session-read failure', restoreStart);
  const eventStart = source.indexOf('supabase.auth.onAuthStateChange');
  const realtimeStart = source.indexOf('void loadVerificationForSession(session)', eventStart);
  const realtimeEnd = source.indexOf('.finally(() => {', realtimeStart);
  assert.ok(restoreStart >= 0 && restoreEnd > restoreStart);
  assert.ok(eventStart >= 0 && realtimeStart > eventStart && realtimeEnd > realtimeStart);
  const confirmed = /Boolean\(session && !session\.user\.is_anonymous && session\.user\.email_confirmed_at\)/;
  const retained = /setSession\(permanentSession \? session : null\);[\s\S]*setAuthenticated\(permanentSession\);[\s\S]*setSnapshot\(INITIAL_VERIFICATION_SNAPSHOT\);/;
  assert.match(source.slice(restoreStart, restoreEnd), confirmed);
  assert.match(source.slice(restoreStart, restoreEnd), retained);
  assert.match(source.slice(eventStart, realtimeStart), confirmed);
  assert.match(source.slice(realtimeStart, realtimeEnd), retained);
  assert.match(initial, /INITIAL_VERIFICATION_SNAPSHOT[^=]*=\s*\{\s*state:\s*'UNVERIFIED',\s*parentLinkState:\s*'none'/);
});

test('a failed session read still clears auth rather than preserving stale identity', () => {
  const source = read('src/context/VerificationContext.tsx');
  const start = source.indexOf('if (sessionError) {');
  const end = source.indexOf('const session = sessionData.session;', start);
  assert.ok(start >= 0 && end > start);
  assert.match(source.slice(start, end), /setSession\(null\);[\s\S]*setAuthenticated\(false\);[\s\S]*setSnapshot\(INITIAL_VERIFICATION_SNAPSHOT\);/);
});
