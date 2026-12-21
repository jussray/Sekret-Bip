import { expect, test, type Page } from '@playwright/test';

async function chooseLook(page: Page, id: 'canon' | 'moonlit' | 'golden') {
  await page.getByRole('button', { name: 'Customize your room in VibeLab', exact: true }).click();
  await page.getByTestId('room-vibelab-tab-lighting').click();
  const choice = page.getByTestId('room-render-profile-' + id);
  await choice.scrollIntoViewIfNeeded();
  await choice.click();
  await page.getByTestId('room-vibelab-save').click();
  await expect(page.getByTestId('room-vibelab-save')).not.toBeVisible();
}

async function companionArtwork(page: Page) {
  return page.getByTestId('room-companion-visual').evaluate((node) => {
    const images = Array.from(node.querySelectorAll('img')).map((img) => img.getAttribute('src'));
    const backgrounds = Array.from(node.querySelectorAll<HTMLElement>('*'))
      .map((element) => element.style.backgroundImage).filter(Boolean);
    return { images, backgrounds };
  });
}

test('room look switches, persists and restores canon without replacing companion art', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/(teen)/room', { waitUntil: 'domcontentloaded' });
  const visual = page.getByTestId('room-companion-visual');
  const grade = page.getByTestId('room-cinematic-grade');
  await expect(visual).toBeVisible({ timeout: 30_000 });
  await expect(visual).toHaveCount(1);
  await expect(grade).toHaveCount(0);
  await expect(page.getByTestId('room-production-art')).toBeVisible();
  await expect.poll(async () => {
    const art = await companionArtwork(page);
    return art.images.filter(Boolean).length + art.backgrounds.length;
  }).toBeGreaterThan(0);
  const originalArtwork = await companionArtwork(page);
  await chooseLook(page, 'moonlit');
  await expect(grade).toHaveCSS('background-color', 'rgba(31, 17, 67, 0.08)');
  await expect(grade).toHaveCSS('pointer-events', 'none');
  expect(await companionArtwork(page)).toEqual(originalArtwork);
  await chooseLook(page, 'golden');
  await expect(grade).toHaveCSS('background-color', 'rgba(167, 99, 45, 0.06)');
  expect(await companionArtwork(page)).toEqual(originalArtwork);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(grade).toHaveCSS('background-color', 'rgba(167, 99, 45, 0.06)', { timeout: 30_000 });
  await expect(visual).toHaveCount(1);
  await chooseLook(page, 'canon');
  await expect(grade).toHaveCount(0);
  await expect(page.getByTestId('room-companion-hit-target')).toBeVisible();
  expect(await companionArtwork(page)).toEqual(originalArtwork);
});
