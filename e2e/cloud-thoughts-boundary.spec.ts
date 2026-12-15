import { expect, test } from '@playwright/test';

test('unauthenticated direct Cloud navigation stays behind the public boundary', async ({ page }) => {
  await page.goto('/cloud?bipDevAudience=teen');

  // RootLayout permits the public welcome or an explicit sign-in redirect.
  // Require a positive public surface AND its route; an empty page is not proof.
  await expect.poll(async () => {
    const pathname = new URL(page.url()).pathname;
    if (pathname === '/' && await page.getByTestId('web-welcome-enter').isVisible()) {
      return 'public-welcome';
    }
    if (pathname === '/login'
      && await page.getByLabel('Email', { exact: true }).isVisible()
      && await page.getByLabel('Password', { exact: true }).isVisible()
      && await page.getByRole('button', { name: 'Log in', exact: true }).isVisible()) {
      return 'public-login';
    }
    return 'boundary-unresolved';
  }, { timeout: 25_000 }).toMatch(/^public-(welcome|login)$/);
  await expect(page.getByTestId('cloud-thought-input')).toHaveCount(0);
  await expect(page.getByTestId('cloud-thought-send')).toHaveCount(0);
  await expect(page.getByTestId('cloud-thought-retry')).toHaveCount(0);

  const publicText = await page.locator('body').innerText();
  expect(publicText).not.toContain("Cloud couldn't answer right now");
  expect(publicText).not.toContain('What you type is processed to create a reply');
});
