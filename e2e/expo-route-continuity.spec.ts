import { expect, test } from '@playwright/test';

for (const [url, heading] of [
  ['/suspended', 'Account access paused'],
  ['/manual-review', 'Account review'],
] as const) {
  test(heading + ' renders a no-data status view at phone width', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(url);
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    await expect(page.getByText('support@sekretbip.net', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await expect(page.getByRole('textbox')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  });
}
