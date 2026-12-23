import { expect, test } from '@playwright/test';

test('public signup stays retryable when no Auth request reaches the server', async ({ page }) => {
  let signupAttempts = 0;
  let passwordProbeAttempts = 0;

  await page.route('**/auth/v1/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (request.method() === 'POST' && url.pathname.endsWith('/signup')) {
      signupAttempts += 1;
      await route.abort('failed');
      return;
    }

    if (
      request.method() === 'POST' &&
      url.pathname.endsWith('/token') &&
      url.searchParams.get('grant_type') === 'password'
    ) {
      passwordProbeAttempts += 1;
      await route.abort('failed');
      return;
    }

    // No request from this test may reach real production Auth.
    await route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Blocked by public signup transport test.' }),
    });
  });

  await page.goto('/signup?side=teen');
  await expect(page.getByText('Choose your age range', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Select an age range to continue', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: /13\s*[–-]\s*15/i }).click();
  await page.getByRole('button', { name: /Continue to sign up/i }).click();

  await expect(page.getByText('Your space, your story.')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('textbox', { name: 'Email' }).fill('fresh-public-signup@example.invalid');
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill('PlaywrightOnly-123!');
  await page.getByRole('textbox', { name: 'Confirm password', exact: true }).fill('PlaywrightOnly-123!');
  await page.getByRole('button', { name: 'Next' }).click();

  await page.getByRole('textbox', { name: 'Username' }).fill('fresh_public_signup');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Create Account' }).click();

  await expect(page.getByRole('alert')).toHaveText(
    'We could not reach the account server. Check your connection and try again.',
    { timeout: 30_000 },
  );
  await expect(page.getByText('Check your email')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Create Account' })).toBeEnabled();
  expect(signupAttempts).toBe(2);
  expect(passwordProbeAttempts).toBe(1);
});

test('unconfirmed login can request another link without granting access', async ({ page }) => {
  let requests = 0;
  await page.route('**/auth/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST, GET, OPTIONS' };
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers });
      return;
    }
    if (url.pathname.endsWith('/resend')) {
      requests++;
      const payload = route.request().postDataJSON();
      expect(payload.type).toBe('signup');
      expect(payload.email).toBe('pending@example.invalid');
      expect(url.searchParams.get('redirect_to')).toContain('side=parent');
      await route.fulfill({ status: 200, headers, json: {} });
      return;
    }
    await route.fulfill({ status: 400, headers, json: { code: 'email_not_confirmed', msg: 'Email not confirmed' } });
  });
  await page.goto('/login?side=parent');
  await page.getByPlaceholder('Email address').fill('pending@example.invalid');
  await page.getByPlaceholder('Password').fill('SyntheticOnly-123!');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toContainText(/email not confirmed/i);
  await page.getByRole('button', { name: 'Resend confirmation email' }).click();
  await expect(page.getByText(/Request accepted\. If your account still needs confirmation/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resend confirmation email' })).toBeDisabled();
  await expect(page).toHaveURL(/\/login(?:\?|$)/);
  expect(requests).toBe(1);
});


// Issue #1270: the isolated auth-transport suite must also prove the positive
// transition after provider confirmation. The public production smoke above
// remains independently runnable and never creates an account.
test('confirmed account resumes parent onboarding after a bounded resend', async ({ page, baseURL }) => {
  test.skip(!baseURL || new URL(baseURL).hostname !== '127.0.0.1',
    'Synthetic session and database fixtures belong to the isolated auth-transport suite only.');

  const origin = new URL(baseURL!).origin;
  const email = 'recovery@example.invalid';
  const userId = '11111111-1111-4111-8111-111111111111';
  const timestamp = new Date().toISOString();
  let confirmed = false;
  let resendRequests = 0;
  let deniedLogins = 0;
  let confirmedLogins = 0;
  let authoritativeReads = 0;
  let consentReads = 0;

  const user = () => ({
    id: userId, aud: 'authenticated', role: 'authenticated', email,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {}, identities: [], created_at: timestamp,
    updated_at: timestamp, is_anonymous: false,
    ...(confirmed ? { email_confirmed_at: timestamp, confirmed_at: timestamp } : {}),
  });

  const session = () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const claims = Buffer.from(JSON.stringify({
      sub: userId, aud: 'authenticated', role: 'authenticated', exp,
    })).toString('base64url');
    return {
      access_token: [header, claims, 'synthetic'].join('.'),
      refresh_token: 'fixture-refresh-token', token_type: 'bearer',
      expires_in: 3600, expires_at: exp, user: user(),
    };
  };

  // Nothing outside the local application or the deliberately fake provider
  // may be contacted by this test. Even unexpected provider writes fail closed.
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) {
      if (request.method() === 'GET' && !url.pathname.startsWith('/api/')) {
        await route.continue();
      } else {
        await route.abort();
      }
      return;
    }
    if (url.hostname !== 'playwright.invalid') {
      await route.abort();
      return;
    }
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'POST, GET, OPTIONS',
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers });
      return;
    }
    const respond = (status: number, json: unknown) => route.fulfill({ status, headers, json });

    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      expect(request.method()).toBe('POST');
      expect(request.postDataJSON().email).toBe(email);
      if (!confirmed) {
        deniedLogins++;
        await respond(400, { code: 'email_not_confirmed', msg: 'Email not confirmed' });
      } else {
        confirmedLogins++;
        await respond(200, session());
      }
      return;
    }
    if (url.pathname === '/auth/v1/resend' && request.method() === 'POST') {
      resendRequests++;
      const payload = request.postDataJSON();
      expect(payload.type).toBe('signup');
      expect(payload.email).toBe(email);
      expect(url.searchParams.get('redirect_to')).toContain('side=parent');
      await respond(200, {});
      return;
    }
    if (url.pathname === '/auth/v1/user' && request.method() === 'GET') {
      if (confirmed) {
        authoritativeReads++;
        await respond(200, user());
      } else {
        await respond(401, { message: 'Not authenticated' });
      }
      return;
    }
    if (confirmed && request.method() === 'GET' && url.pathname.startsWith('/rest/v1/')) {
      if (url.pathname === '/rest/v1/user_consents') consentReads++;
      // A newly confirmed account has no founder privileges, no completed
      // onboarding and no persisted consent. Do not fabricate any of them.
      await respond(200, []);
      return;
    }
    await respond(403, { message: 'Unexpected request blocked by synthetic recovery fixture.' });
  });

  await page.goto('/login?side=parent');
  await page.getByPlaceholder('Email address').fill(email);
  await page.getByPlaceholder('Password').fill('SyntheticOnly-123!');
  const login = page.getByRole('button', { name: 'Log in' });
  await login.click();
  await expect(page.getByRole('alert')).toContainText(/email not confirmed/i);

  const resend = page.getByRole('button', { name: 'Resend confirmation email' });
  await resend.click();
  await expect(page.getByText(/Request accepted\. If your account still needs confirmation/)).toBeVisible();
  await expect(resend).toBeDisabled();
  await expect(page).toHaveURL(/\/login(?:\?|$)/);

  // Acceptance of a resend request must not grant authentication.
  await login.click();
  await expect(page.getByRole('alert')).toContainText(/email not confirmed/i);
  expect(deniedLogins).toBe(2);
  expect(resendRequests).toBe(1);
  expect(confirmedLogins).toBe(0);

  // Simulate the provider completing verification, then exercise real app
  // sign-in and the server-authoritative post-auth bootstrap.
  confirmed = true;
  await login.click();
  await expect(page).toHaveURL(/\/consent(?:\?|$)/, { timeout: 30_000 });
  await expect(page.getByText('Your choices should be clear.')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('side')).toBe('parent');
  expect(confirmedLogins).toBe(1);
  expect(authoritativeReads).toBeGreaterThan(0);
  expect(consentReads).toBeGreaterThan(0);
  expect(resendRequests).toBe(1);
});
