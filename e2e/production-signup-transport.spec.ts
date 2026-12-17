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
  await expect(page.getByText('How old are you?')).toBeVisible({ timeout: 30_000 });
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
