import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const layout = await readFile(new URL('../app/_layout.tsx', import.meta.url), 'utf8');
const helper = await readFile(new URL('../app/find-family.tsx', import.meta.url), 'utf8');
// Execute exactly the unauthenticated branch of the actual root route boundary.
// No React/native runtime or production auth/database is invoked.
const onboarding = layout.match(/const PUBLIC_ONBOARDING_SEGMENTS = new Set\(\[[\s\S]*?\]\);/)?.[0];
const guardStart = layout.indexOf('    const routeSegments = Array.from(segments) as string[];');
const guardEnd = layout.indexOf('    // Founder Preview', guardStart);
assert.ok(onboarding && guardStart >= 0 && guardEnd > guardStart, 'root boundary extraction must exist');
const branch = layout.slice(guardStart, guardEnd).replace(' as string[]', '');

function route(segments, options = {}) {
  const redirected = [];
  const ctx = {
    segments, isSupabaseConfigured: true, isAuthenticated: false,
    isAuthResolved: true, isLoading: false, isVerificationLoading: false,
    router: { replace: value => redirected.push(value) }, ...options,
  };
  const next = vm.runInNewContext(onboarding + '\n(function(){\n' + branch + '\nreturn "continue-existing-authenticated-policy";\n})()', ctx);
  return { redirected, next };
}

test('exact signed-out public doorway is allowed without granting authentication', () => {
  assert.deepEqual(route(['find-family']), { redirected: [], next: undefined });
});
test('public route exception does not include nested or similarly named paths', () => {
  for (const path of [['find-family','private'], ['find-family-account'], ['find-family-private'], ['(parent)','find-family'], ['(teen)','find-family']]) {
    assert.deepEqual(route(path).redirected, ['/(auth)/login'], path.join('/'));
  }
});
test('private, guardian, teen, safety, developer and nonpublic onboarding routes still redirect', () => {
  for (const path of [['(teen)','pages'], ['(parent)','room'], ['(profile)','settings'], ['(social)','circle'], ['(safety)','manual-review'], ['(dev)','control-room'], ['(onboarding)','parent-setup'], ['(onboarding)','consent'], ['unknown']]) {
    assert.deepEqual(route(path).redirected, ['/(auth)/login'], path.join('/'));
  }
});
test('existing public root, auth and named onboarding exemptions stay unchanged', () => {
  for (const path of [[], ['(auth)','login'], ['(auth)','signup'], ['(auth)','age-gate'], ['(onboarding)','welcome'], ['(onboarding)','age'], ['(onboarding)','parental-consent'], ['(onboarding)','parent-splash'], ['(onboarding)','parent-welcome']]) {
    assert.deepEqual(route(path).redirected, [], path.join('/'));
  }
});
test('loading and authenticated route policy remain separate from public exemption', () => {
  for (const opts of [{isAuthResolved:false},{isLoading:true},{isVerificationLoading:true}]) {
    assert.deepEqual(route(['(parent)','room'],opts),{redirected:[],next:undefined});
  }
  assert.deepEqual(route(['(parent)','room'],{isAuthenticated:true}),{redirected:[],next:'continue-existing-authenticated-policy'});
});
test('doorway still points only to existing public setup/auth routes and no data client', () => {
  const targets = [...helper.matchAll(/targetRoute:\s*['"]([^'"]+)['"]/g)].map(m=>m[1]);
  assert.deepEqual(targets.sort(), ['/(auth)/login','/(onboarding)/parent-splash','/(onboarding)/welcome'].sort());
  assert.match(helper,/Suggestions don’t verify age or grant access/);
  assert.doesNotMatch(helper,/\b(fetch|XMLHttpRequest|getSupabase|AsyncStorage|localStorage|sessionStorage)\b/);
});
