import { expect, test } from '@playwright/test';

// One family scene must work at each viewport, not just one cropped child card.
for (const viewport of [
  { width: 320, height: 568, name: 'small-phone' },
  { width: 390, height: 844, name: 'mobile' },
  { width: 1363, height: 936, name: 'reported-desktop' },
  { width: 1440, height: 900, name: 'desktop' },
]) {
  test(`entire canon family shares one front door on ${viewport.name}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/?bipDevAudience=teen', { waitUntil: 'domcontentloaded' });

    const composition = page.getByTestId('family-composition');
    await expect(composition).toBeVisible();
    const box = await composition.boundingBox();
    expect(box).not.toBeNull();
    // The complete approved scene must fit rather than forcing the entry
    // actions below the fold. Desktop remains a substantial full portrait.
    expect(box!.width).toBeGreaterThan(viewport.width < 520 ? viewport.width * 0.83 : 620);
    await expect(composition).toBeInViewport({ ratio: 0.98 });
    await expect(page.getByTestId('web-welcome-enter')).toBeInViewport({ ratio: 1 });
    // This repository's normal Playwright development server offers sign-in
    // through its existing no-provider test path; never hide a regression.
    await expect(page.getByTestId('web-welcome-sign-in')).toBeInViewport({ ratio: 1 });
    expect(box!.height).toBeGreaterThan(viewport.width < 520 ? 270 : 450);

    const ids = ['dad','mom','sy','night','suhana','cloud','bip-jr-1','bip-jr-2','bip-jr-3','bip-jr-4'];
    const names = ['Dad','Mom','Sy','Night','Suhana','Cloud','The Spark','The Giggle','The Dreamer','The Explorer'];
    for (const [i,id] of ids.entries()) {
      const member = page.getByTestId(`family-member-${id}`);
      await expect(member).toHaveCount(1);
      const name = i < 6 ? new RegExp('^Meet ' + names[i] + ',') : 'Meet ' + names[i];
      await expect(member).toHaveAccessibleName(name);
      const actor = member.getByTestId(`family-actor-${id}`);
      await expect(actor).toBeVisible();
      await expect.poll(() => actor.evaluate(el => [el, ...Array.from(el.querySelectorAll('*'))].some(node => node instanceof HTMLImageElement && node.complete && node.naturalWidth > 0)), { timeout: 15000 }).toBe(true);
    }
    await expect(page.getByTestId('family-member-ja')).toHaveCount(0);
    await expect(page.getByTestId('canon-companion-scroll')).toHaveCount(0);
    await expect(page.getByTestId('web-welcome-hero-safe-area')).toHaveCount(0);

    const hero = page.getByTestId('web-welcome-hero-teen');
    await expect(hero).toBeVisible();
    await expect(hero).toHaveAccessibleName(/Suhana centered, Sy and Night facing outward/);
    await expect(page.getByTestId('family-art-load-error')).toHaveCount(0);
    await expect(page.getByTestId('family-world-background')).toBeVisible();
    await expect(page.getByTestId('family-world-foreground')).toBeVisible();
    await expect(composition.getByText('Dad', { exact: true })).toHaveCount(0);

    await testInfo.attach(`welcome-first-viewport-${viewport.name}.png`, {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    });
    await page.getByTestId('family-member-bip-jr-2').click();
    await expect(page.getByTestId('canon-companion-detail')).toContainText('The Giggle');
    await page.getByTestId('canon-companion-close').click();
    await expect(page.getByTestId('canon-companion-detail')).toHaveCount(0);

    await expect(page.getByTestId('web-welcome-enter')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('web-welcome-hero-bip-jr')).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    expect(overflow).toBe(false);
    await testInfo.attach(`family-front-door-${viewport.name}.png`, {
      body: await page.screenshot({ fullPage: true, animations: 'disabled' }),
      contentType: 'image/png',
    });
  });
}

test('Bip Jr welcome and parent entry remain isolated from public family hero', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?bipDevAudience=bip-jr', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('web-welcome-hero-bip-jr')).toBeVisible();
  await expect(page.getByTestId('family-composition')).toHaveCount(0);
  await expect(page.getByTestId('web-welcome-enter')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('web-welcome-enter')).toHaveAccessibleName(
    'Bip Jr family welcome — continue to family setup',
  );
});


for (const viewport of [
  { width: 320, height: 568, name: 'small-phone' },
  { width: 390, height: 844, name: 'mobile' },
  { width: 1363, height: 936, name: 'desktop' },
]) {
  test(`real age-gate controls stay framed and reachable on ${viewport.name}`, async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/?bipDevAudience=teen', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('web-welcome-enter').click();
    await expect(page.getByText('Choose your age range', { exact: true })).toBeVisible();
    const continueButton = page.getByRole('button', { name: 'Select an age range to continue' });
    await expect(continueButton).toBeDisabled();
    await expect(continueButton).toBeInViewport({ ratio: 1 });
    const parentLink = page.getByRole('link', { name: "I'm a parent" });
    await expect(parentLink).toBeInViewport({ ratio: 1 });
    const ageChoice = page.getByRole('button', { name: /Under 13/ });
    await expect(ageChoice).toBeInViewport({ ratio: 0.7 });
    const optionBox = await ageChoice.boundingBox();
    expect(optionBox!.width).toBeLessThanOrEqual(760);
    await ageChoice.click();
    await expect(page.getByText('A parent needs to help', { exact: true })).toBeVisible();
    // Choosing an age range updates local UI only; do not continue and
    // persist an onboarding decision or create any account.
    await testInfo.attach(`age-gate-${viewport.name}.png`, {
      body: await page.screenshot({ animations: 'disabled' }),
      contentType: 'image/png',
    });
  });
}
