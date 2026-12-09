import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { isMatchingPasswordGrant } from '../scripts/live-auth-provider-proof.mjs';

const root = process.cwd();
const specPath = path.join(root, 'e2e/live-onboarding-email.spec.ts');
const familySpecPath = path.join(root, 'e2e/live-family-authority.spec.ts');
const liveConfigPath = path.join(root, 'playwright.live-onboarding.config.ts');
const workflowPath = path.join(root, '.github/workflows/live-signup-proof.yml');
const mailboxPath = path.join(root, 'scripts/live-signup-mailbox.mjs');
const signupSourcePath = path.join(root, 'app/(auth)/signup.tsx');

function readText(filePath) {
  return fs.readFileSync(filePath, 'utf8');
}

test('live onboarding email smoke separates always-run readiness from explicit live writes', () => {
  const source = readText(specPath);
  const workflow = readText(workflowPath);

  assert.match(source, /LIVE_ONBOARDING_PHASE/);
  assert.match(source, /LIVE_ONBOARDING_EMAIL/);
  assert.match(source, /LIVE_PARENT_INVITE_EMAIL/);
  assert.match(source, /shouldRunReadiness/);
  assert.match(source, /test\.skip\(!shouldRunReadiness/);
  assert.match(source, /test\.skip\(!shouldRunSignup/);
  assert.match(source, /test\.skip\(!shouldRunUnverified/);
  assert.match(source, /test\.skip\(!shouldRunSignIn/);
  assert.match(source, /test\.skip\(!shouldRunInvite/);
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /target_sha:/);
  assert.match(workflow, /preview_url:/);
  assert.match(workflow, /confirm_live_write:/);
  assert.match(workflow, /confirm_family_authority_write:/);
  assert.doesNotMatch(workflow, /\n  push:/);
  assert.match(workflow, /group: live-signup-/);
  assert.match(workflow, /github\.event_name == 'workflow_dispatch'.*'write'.*github\.event\.pull_request\.number/);
  assert.match(workflow, /cancel-in-progress:.*github\.event_name == 'pull_request'/);
  assert.doesNotMatch(workflow, /\[live-signup-proof\]/);
  assert.match(workflow, /GITHUB_EVENT_NAME.*workflow_dispatch/);
  assert.match(workflow, /CONFIRM_LIVE_WRITE.*true/);
  assert.match(workflow, /steps\.opt_in\.outputs\.enabled == 'true'/);
  assert.match(workflow, /steps\.family_opt_in\.outputs\.enabled == 'true'/);
  assert.doesNotMatch(workflow, /wrangler deploy|deploy:web:production|deploy:api:production/);
});

test('confirmation checkpoint does not claim verified email delivery', () => {
  const source = readText(signupSourcePath);
  const start = source.indexOf('function showConfirmationSuccess');
  const end = source.indexOf('function showUnconfirmedSignupOutcome', start);
  assert.ok(start >= 0 && end > start);
  const prompt = source.slice(start, end);
  assert.match(prompt, /This screen cannot verify delivery/);
  assert.doesNotMatch(prompt, /We sent a confirmation link/);
});

test('confirmation screen allows bounded retry after failure and only one accepted provider resend without duplicating signup', () => {
  const source = readText(signupSourcePath);
  const helper = readText(path.join(root, 'src/features/auth/confirmationResend.mjs'));
  const start = source.indexOf('async function handleResendConfirmation()');
  const end = source.indexOf('function showUnconfirmedSignupOutcome', start);
  assert.ok(start >= 0 && end > start);
  const handler = source.slice(start, end);
  assert.match(handler, /if \(!success \|\| resendAcceptedRef\.current \|\| resendBusyRef\.current\) return;/);
  assert.match(handler, /resendBusyRef\.current = true;[\s\S]*await resend\.request\(email, \(recipient\) => sb\.auth\.resend\(\{/);
  assert.match(handler, /type: 'signup'/);
  assert.match(handler, /email: recipient/);
  assert.match(handler, /emailRedirectTo: buildEmailConfirmationRedirectUrl\(preferredSide\)/);
  assert.match(handler, /if \(result === 'accepted'\) \{\s*resendAcceptedRef\.current = true;\s*setResendAccepted\(true\);/);
  assert.equal((handler.match(/resendAcceptedRef\.current = true;/g) ?? []).length, 1);
  assert.equal((handler.match(/setResendAccepted\(true\)/g) ?? []).length, 1);
  assert.match(handler, /finally \{\s*setResendWait\(resend\.remainingMs\(\)\);\s*resendBusyRef\.current = false;\s*setResendLoading\(false\);/);
  assert.match(helper, /const email = rawEmail\.trim\(\)/);
  assert.match(helper, /if \(inFlight \|\| now\(\) < nextAllowedAt\) return 'throttled'/);
  assert.match(helper, /nextAllowedAt = now\(\) \+ 60_000/);
  assert.match(helper, /result\?\.error === null \? 'accepted' : 'failed'/);
  assert.match(helper, /console\.warn\('LOGIN_CONFIRMATION_RESEND_FAILED'\)/);
  assert.equal((helper.match(/console\.warn\(/g) ?? []).length, 1);
  assert.doesNotMatch(handler, /console\.(?:warn|log|error)\(|auth\.signUp\(|updateUser\(|setSuccess\(true\)|setSession\(|router\./);
  assert.match(source, /accessibilityLabel="Resend confirmation link"/);
  assert.match(source, /disabled=\{resendAccepted \|\| resendLoading \|\| resendWait > 0\}/);
  assert.match(handler, /Request accepted\. A link may arrive/);
  assert.doesNotMatch(handler, /Email sent successfully|Another email was sent/);
});

test('opaque 504 signup responses enter the existing ambiguous recovery path', () => {
  const source = readText(signupSourcePath);

  assert.match(source, /function authErrorStatus\(error: unknown\): number \| null/);
  assert.match(source, /if \(authErrorStatus\(error\) === 504\) return true;/);
  assert.match(source, /const status = authErrorStatus\(error\);\s*return status !== null && status >= 400;/);
  assert.match(source, /options: \{ emailRedirectTo: redirectTo, data: metadata \}/);
  assert.match(source, /if \(isAmbiguousSignupError\(authErr\)\) \{[\s\S]*recoverAmbiguousSignup\(sb, e, p, metadata, redirectTo, authErr\)/);
  assert.doesNotMatch(source, /The account server received your signup request, but confirmation is delayed/);
  assert.match(source, /function showUnconfirmedSignupOutcome\(\)/);
  assert.match(source, /We cannot confirm that your account was created or that a confirmation email was sent/);
  assert.match(source, /if \(initialSignupReachedAuth\) \{\s*showUnconfirmedSignupOutcome\(\);\s*return true;/);
  assert.equal((source.match(/showUnconfirmedSignupOutcome\(\);/g) ?? []).length, 3);
});

test('server-reached ambiguous signup never resubmits signUp', () => {
  const source = readText(signupSourcePath);
  const recoveryStart = source.indexOf('async function recoverAmbiguousSignup');
  const serverReachedGuard = source.indexOf('if (initialSignupReachedAuth) {', recoveryStart);
  const retrySignup = source.indexOf('await sb.auth.signUp({', recoveryStart);

  assert.ok(recoveryStart >= 0);
  assert.ok(serverReachedGuard > recoveryStart);
  assert.ok(retrySignup > serverReachedGuard);
  assert.match(source, /Only a transport failure with no Auth response may retry signup once/);
  assert.match(source, /let retryThrown: unknown = null/);
  assert.match(source, /catch \(retryError\) \{\s*retryThrown = retryError;\s*console\.warn\('\[signup\] retry failed after ambiguous transport response'\);\s*\}/);
  assert.doesNotMatch(source, /initialSignupReachedAuth \|\| retryReachedAuth/);
});

test('readiness mode reaches final Teen signup submit without creating an account', () => {
  const source = readText(specPath);
  const workflow = readText(workflowPath);

  assert.match(source, /phase === 'readiness'/);
  assert.match(source, /exact preview reaches final Teen signup submit without an account write/);
  assert.match(source, /let accountWriteAttempted = false/);
  assert.match(source, /auth\/v1\/signup/);
  assert.match(source, /getByPlaceholder\('Email address'\)/);
  assert.match(source, /getByPlaceholder\('username'\)/);
  assert.match(source, /getByRole\('button', \{ name: \/create account\/i \}\)/);
  assert.match(source, /expect\(accountWriteAttempted\)\.toBe\(false\)/);
  assert.match(source, /const visibleAlert = \(await alert\.count\(\)\) > 0/);
  assert.match(source, /textContent\(\{ timeout: 500 \}\)/);
  assert.doesNotMatch(source, /visibleAlert: await alert\.textContent/);

  const readinessStart = workflow.indexOf('      - name: Prove exact-preview browser readiness without account write');
  const readinessEnd = workflow.indexOf('\n      - name:', readinessStart + 1);
  assert.ok(readinessStart >= 0 && readinessEnd > readinessStart);
  const readinessStep = workflow.slice(readinessStart, readinessEnd);

  assert.match(readinessStep, /LIVE_ONBOARDING_PHASE: readiness/);
  assert.match(readinessStep, /npx playwright test --config=playwright\.live-onboarding\.config\.ts/);
  assert.doesNotMatch(readinessStep, /\n\s+if:/);
});

test('live signup tolerates bounded Auth latency and distinguishes transport noise from page failures', () => {
  const source = readText(specPath);

  assert.match(source, /test\.setTimeout\(180_000\)/);
  assert.match(source, /authObservations/);
  assert.match(source, /networkConsoleErrors/);
  assert.match(source, /pageErrors/);
  assert.match(source, /page\.on\('pageerror'/);
  assert.match(source, /signup should leave its pending state/);
  assert.match(source, /timeout: 120_000/);
  assert.match(source, /getByText\('Check your email', \{ exact: true \}\)/);
  assert.match(source, /authObservations\.some\(\(observation\) => observation\.path\.endsWith\('\/signup'\)\)/);
  assert.match(source, /expect\(pageErrors\)\.toEqual\(\[\]\)/);
  assert.doesNotMatch(source, /expect\(consoleErrors\)\.toEqual\(\[\]\)/);
  assert.doesNotMatch(source, /getByText\(\/consent\|privacy\|continue\/i\)/);
});

test('live onboarding email smoke proves returning-user authentication with bounded retries', () => {
  const source = readText(specPath);

  assert.match(source, /LIVE_SIGNIN_ATTEMPTS/);
  assert.match(source, /LIVE_SIGNIN_RETRY_MS/);
  assert.match(source, /authenticated_returning_user/);
  assert.match(source, /expect\(signedIn,[\s\S]*Returning teen sign-in never completed/);
  assert.match(source, /not\.toHaveURL\(\/\\\/login/);
});

test('returning-user Playwright proof requires welcome email provider acceptance', () => {
  const source = readText(specPath);
  const workflow = readText(workflowPath);

  assert.match(source, /send-welcome-email/);
  assert.match(source, /welcome-email-response/);
  assert.match(source, /await expect\.poll\(\(\) => welcomeResponses\.length/);
  assert.match(source, /latestWelcome\?\.status\)\.toBe\(200\)/);
  assert.match(source, /\['sent', 'already_sent'\]/);
  assert.match(workflow, /src\/services\/auth\/welcomeEmail\.ts/);
  assert.match(workflow, /supabase\/functions\/send-welcome-email\/\*\*/);
  assert.match(workflow, /test\/welcome-email-contract\.test\.mjs/);
});

test('live signup proof uses one dedicated exact-target Playwright config for signup and family authority proof', () => {
  const config = readText(liveConfigPath);
  const workflow = readText(workflowPath);

  assert.match(config, /LIVE_ONBOARDING_BASE_URL/);
  assert.match(config, /PRODUCTION_BASE_URL/);
  assert.match(config, /testMatch: \['live-onboarding-email\.spec\.ts', 'live-family-authority\.spec\.ts'\]/);
  assert.match(config, /timeout: 120_000/);
  assert.match(config, /workers: 1/);
  assert.match(config, /retries: 0/);
  assert.match(config, /args: \['--no-proxy-server'\]/);
  assert.doesNotMatch(config, /proxy:\s*\{/);
  assert.doesNotMatch(config, /production-smoke\.spec\.ts|production-signup-transport\.spec\.ts/);
  assert.match(workflow, /npx playwright test --config=playwright\.live-onboarding\.config\.ts/);
  assert.match(workflow, /npx playwright test e2e\/live-family-authority\.spec\.ts --config=playwright\.live-onboarding\.config\.ts/);
});

test('PR live signup readiness fails closed until an isolated exact-head Pages preview exists', () => {
  const workflow = readText(workflowPath);

  assert.match(workflow, /Resolve isolated preview URL/);
  assert.match(workflow, /cloudflare-workers-and-pages\[bot\]/);
  assert.match(workflow, /Branch Preview URL:/);
  assert.match(workflow, /LIVE_ONBOARDING_BASE_URL=\$\{parsed\.origin\}/);
  assert.match(workflow, /Verify isolated preview is exact head/);
  assert.match(workflow, /hostname\.endsWith\('\.pages\.dev'\)/);
  assert.match(workflow, /body\?\.commitSha === expected/);
  assert.match(workflow, /body\?\.environment === 'preview'/);
  assert.match(workflow, /Exact isolated preview verified/);
  assert.match(workflow, /artifacts\/live-signup-readiness\.json/);
  assert.match(workflow, /scope: 'live-signup-preview-readiness'/);
  assert.match(workflow, /classification: 'cloudflare-pages-preview-unavailable'/);
  assert.match(workflow, /classification: 'exact-preview-identity-unproven'/);
  assert.match(workflow, /previewIdentityVerified/);
  assert.match(workflow, /releaseMarkerStatus/);
  assert.match(workflow, /releaseMarkerEnvironment/);
  assert.match(workflow, /providerState/);
  assert.match(workflow, /liveWriteAuthorized/);
  assert.match(workflow, /PR_HEAD_REF:/);
  assert.match(workflow, /PAGES_PROJECT: sekret-bip/);
  assert.match(workflow, /branchAliasCandidates/);
  assert.match(workflow, /slug\.slice\(0, 28\)/);
  assert.match(workflow, /probeExactBranchAlias/);
  assert.match(workflow, /body\?\.commitSha === expected/);
  assert.match(workflow, /body\?\.environment === 'preview'/);
  assert.match(workflow, /body\?\.branch === headRef/);
  assert.match(workflow, /branch-alias-exact-release-marker/);
  assert.match(workflow, /Date\.now\(\) \+ 600_000/);
  assert.match(workflow, /setTimeout\(resolve, 10_000\)/);
  assert.match(workflow, /CONFIRM_LIVE_WRITE: \$\{\{ inputs\.confirm_live_write \|\| false \}\}/);
  assert.doesNotMatch(workflow, /releaseMarkerCommitSha/);
  assert.doesNotMatch(workflow, /fix-production-signup-age-co\.sekret-bip\.pages\.dev/);
  assert.doesNotMatch(workflow, /LIVE_ONBOARDING_BASE_URL: https:\/\/sekretbip\.net/);
});

test('live signup proof mailbox is disposable, non-personal, single-pass decoded, and cleaned up', () => {
  const workflow = readText(workflowPath);
  const mailbox = readText(mailboxPath);

  assert.match(mailbox, /https:\/\/api\.mail\.tm/);
  assert.match(mailbox, /https:\/\/mail\.tm/);
  assert.match(mailbox, /if \(Array\.isArray\(body\)\) return body;/);
  assert.match(mailbox, /decodeUrlSeparatorsOnce/);
  assert.doesNotMatch(mailbox, /normalizeHtmlEntities/);
  assert.doesNotMatch(mailbox, /replaceAll\('&amp;'/);
  assert.match(mailbox, /\/domains\?page=1/);
  assert.match(mailbox, /\/accounts/);
  assert.match(mailbox, /\/token/);
  assert.match(mailbox, /\/messages\?page=1/);
  assert.match(mailbox, /method: 'DELETE'/);
  assert.match(workflow, /live-signup-mailbox\.mjs create/);
  assert.match(workflow, /live-signup-mailbox\.mjs confirm/);
  assert.match(workflow, /live-signup-mailbox\.mjs cleanup/);
  assert.doesNotMatch(workflow, /@gmail\.com/i);
  assert.doesNotMatch(mailbox, /@gmail\.com/i);

  const previewStep = workflow.indexOf('Verify isolated preview is exact head');
  const readinessStep = workflow.indexOf('Prove exact-preview browser readiness without account write');
  const mailboxStep = workflow.indexOf('Prepare disposable guest identity and mailbox');
  const signupStep = workflow.indexOf('Create disposable account through exact preview UI');
  const unverifiedStep = workflow.indexOf('Prove unverified signup cannot sign in');
  const confirmStep = workflow.indexOf('Confirm disposable signup email');
  const signInStep = workflow.indexOf('Prove returning-user sign in');
  const familyStep = workflow.indexOf('Prove exact-preview family authority boundaries');
  const cleanupStep = workflow.indexOf('Remove disposable mailbox');
  assert.ok(
    previewStep >= 0
      && previewStep < readinessStep
      && readinessStep < mailboxStep
      && mailboxStep < signupStep
      && signupStep < unverifiedStep
      && unverifiedStep < confirmStep
      && confirmStep < signInStep
      && signInStep < familyStep
      && familyStep < cleanupStep,
  );
});

test('live signup proof workflow binds manual writes to an explicit exact head and preview', () => {
  const workflow = readText(workflowPath);

  assert.match(workflow, /EXPECTED_HEAD_SHA: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.target_sha \|\| github\.event\.pull_request\.head\.sha \}\}/);
  assert.match(workflow, /DISPATCH_PREVIEW_URL:.*inputs\.preview_url/);
  assert.match(workflow, /process\.env\.GITHUB_EVENT_NAME === 'workflow_dispatch'/);
  assert.match(workflow, /persistPreview\(dispatchPreview/);
  assert.match(workflow, /test \"\$actual\" = \"\$EXPECTED_HEAD_SHA\"/);
  assert.match(workflow, /LIVE_ONBOARDING_PHASE: readiness/);
  assert.match(workflow, /LIVE_ONBOARDING_PHASE: signup/);
  assert.match(workflow, /LIVE_ONBOARDING_PHASE: signin/);
  assert.match(workflow, /LIVE_ONBOARDING_PHASE: family/);
  assert.doesNotMatch(workflow, /SUPABASE_SERVICE_ROLE_KEY|CLOUDFLARE_API_TOKEN|wrangler deploy/);
});

test('family authority proof is manual-only, fail-closed, user-scoped, and keeps receipts separate', () => {
  const source = readText(familySpecPath);
  const workflow = readText(workflowPath);

  assert.match(source, /phase === 'family' \|\| phase === 'all'/);
  assert.match(source, /test\.skip\(!shouldRunFamily/);
  assert.match(source, /SEKRET_CONTROLLED_GUARDIAN_EMAIL/);
  assert.match(source, /SEKRET_CONTROLLED_GUARDIAN_PASSWORD/);
  assert.match(source, /CONTROLLED_GUARDIAN_FIXTURE_MISSING/);
  assert.match(source, /verification_state.*VERIFIED_GUARDIAN/);
  assert.match(source, /parent_link_state.*active/);
  assert.match(source, /verification_state\)\.not\.toBe\('VERIFIED_TEEN'\)/);
  assert.match(source, /journal_entries\?select=id&user_id=eq\.\$\{teenProvider\.userId\}/);
  assert.match(source, /expect\(forbiddenTeenJournal\)\.toEqual\(\[\]\)/);
  assert.match(source, /circle_profiles/);
  assert.match(source, /anonymous bip/);
  assert.match(source, /bridge_signals/);
  assert.match(source, /teen_age_assurance_receipts/);
  assert.match(source, /jr_parental_consent_receipts/);
  assert.match(source, /artifacts\/live-family-authority\.json/);
  assert.doesNotMatch(source, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(source, /EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY \|\| productionEnv\.EXPO_PUBLIC_SUPABASE_ANON_KEY/);
  assert.doesNotMatch(source, /service_role/);

  assert.match(workflow, /confirm_family_authority_write:/);
  assert.match(workflow, /CONFIRM_FAMILY_AUTHORITY_WRITE/);
  assert.match(workflow, /CONFIRM_LIVE_WRITE.*true[\s\S]*CONFIRM_FAMILY_AUTHORITY_WRITE.*true/);
  assert.match(workflow, /steps\.family_opt_in\.outputs\.enabled == 'true'/);
  assert.match(workflow, /CONTROLLED_GUARDIAN_FIXTURE_MISSING/);
  assert.match(workflow, /secrets\.SEKRET_CONTROLLED_GUARDIAN_EMAIL/);
  assert.match(workflow, /secrets\.SEKRET_CONTROLLED_GUARDIAN_PASSWORD/);
  assert.match(workflow, /artifacts\/live-family-authority\.json/);

  const familyStep = workflow.slice(
    workflow.indexOf('      - name: Prove exact-preview family authority boundaries'),
    workflow.indexOf('\n      - name:', workflow.indexOf('      - name: Prove exact-preview family authority boundaries') + 1),
  );
  assert.match(familyStep, /if: steps\.family_opt_in\.outputs\.enabled == 'true'/);
  assert.doesNotMatch(familyStep, /SUPABASE_SERVICE_ROLE_KEY|service_role|sb_secret_/);
});

test('live onboarding email smoke proves provider acceptance, not just code generation', () => {
  const source = readText(specPath);

  assert.match(source, /parent-link-create/);
  assert.match(source, /latestInvite\?\.status\)\.toBe\(200\)/);
  assert.match(source, /\.ok\)\.toBe\(true\)/);
  assert.match(source, /\.email\?\.status\)\.toBe\('sent'\)/);
  assert.match(source, /\.email\?\.error_code \?\? null\)\.toBeNull\(\)/);
  assert.doesNotMatch(source, /code created, but email did not send[\s\S]*latestInvite\?\.status\)\.toBeLessThan\(500\)/);
});

test('negative auth proof is account-write gated and requires provider email_not_confirmed before confirmation', () => {
  const source = readText(specPath);
  const workflow = readText(workflowPath);

  assert.match(source, /phase === 'unverified'/);
  assert.match(source, /response\.status\(\)[\s\S]*toBeGreaterThanOrEqual\(400\)/);
  assert.match(source, /email_not_confirmed/);
  assert.match(source, /url\.pathname === '\/auth\/v1\/token'/);
  assert.match(source, /server_rejected_unconfirmed_email/);
  const start = workflow.indexOf('      - name: Prove unverified signup cannot sign in');
  const end = workflow.indexOf('\n      - name:', start + 1);
  const step = workflow.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(step, /if: steps\.opt_in\.outputs\.enabled == 'true'/);
  assert.match(step, /LIVE_ONBOARDING_PHASE: unverified/);
  assert.doesNotMatch(step, /SUPABASE_SERVICE_ROLE_KEY|sb_secret_|service_role/);
});


test('returning sign-in requires a matching provider password grant before navigation proof', () => {
  const source = readText(specPath);
  const helper = source.slice(source.indexOf('async function signInTeen('), source.indexOf('\ntest.describe('));
  assert.match(helper, /page\.waitForResponse\(/);
  assert.match(helper, /grant_type/);
  assert.match(helper, /isMatchingPasswordGrant\(response\.status\(\), providerBody, liveEmail\)/);
  assert.ok(helper.indexOf('isMatchingPasswordGrant(response.status()') < helper.indexOf('not.toHaveURL'));
  assert.doesNotMatch(helper, /attachPageState\([^\n]*providerBody/);
});

test("accepts a successful grant for the controlled identity", () => {
  assert.equal(isMatchingPasswordGrant(200, {"access_token":"synthetic-only","user":{"id":"fixture-id","email":"fixture@example.test"}}, "fixture@example.test"), true);
});
test("rejects a denied grant", () => {
  assert.equal(isMatchingPasswordGrant(401, {"access_token":"synthetic-only","user":{"id":"fixture-id","email":"fixture@example.test"}}, "fixture@example.test"), false);
});
test("rejects redirect-only or malformed responses", () => {
  assert.equal(isMatchingPasswordGrant(200, {}, "fixture@example.test"), false);
});
test("rejects a different account", () => {
  assert.equal(isMatchingPasswordGrant(200, {"access_token":"synthetic-only","user":{"id":"fixture-id","email":"other@example.test"}}, "fixture@example.test"), false);
});
test("rejects a missing access token", () => {
  assert.equal(isMatchingPasswordGrant(200, {"user":{"id":"fixture-id","email":"fixture@example.test"}}, "fixture@example.test"), false);
});
test("rejects an anonymous identity", () => {
  assert.equal(isMatchingPasswordGrant(200, {"access_token":"synthetic-only","user":{"id":"fixture-id","email":"fixture@example.test","is_anonymous":true}}, "fixture@example.test"), false);
});
test("rejects a missing fixture identity", () => {
  assert.equal(isMatchingPasswordGrant(200, {"access_token":"synthetic-only","user":{"id":"fixture-id","email":"fixture@example.test"}}, ""), false);
});

test('live auth artifacts do not retain credential-bearing browser traces', () => {
  const config = readText(liveConfigPath);
  assert.match(config, /trace: 'off'/);
  assert.match(config, /screenshot: 'off'/);
  assert.match(config, /video: 'off'/);
});
