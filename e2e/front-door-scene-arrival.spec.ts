import { expect, test } from '@playwright/test';

type MotionSample = {
  opacity: number;
  transform: string;
  top: number;
  left: number;
  width: number;
  height: number;
};

async function installArrivalSampler(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    const samples: MotionSample[] = [];
    Object.defineProperty(window, '__sekretSceneArrivalSamples', {
      configurable: true,
      value: samples,
    });

    const capture = () => {
      const scene = document.querySelector('[data-testid="web-welcome-scene-arrival"]');
      if (scene instanceof HTMLElement) {
        const style = getComputedStyle(scene);
        const rect = scene.getBoundingClientRect();
        samples.push({
          opacity: Number.parseFloat(style.opacity),
          transform: style.transform,
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        });
      }
      window.requestAnimationFrame(capture);
    };

    window.requestAnimationFrame(capture);
  });
}

async function readSamples(page: import('@playwright/test').Page): Promise<MotionSample[]> {
  return page.evaluate(() => (
    window as typeof window & { __sekretSceneArrivalSamples?: MotionSample[] }
  ).__sekretSceneArrivalSamples ?? []);
}

test('canonical teen front door enters as one scene, settles, and stays interactive', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 390, height: 844 });
  await installArrivalSampler(page);

  await page.goto('/?bipDevAudience=teen', { waitUntil: 'domcontentloaded' });

  const scene = page.getByTestId('web-welcome-scene-arrival');
  const hero = page.getByTestId('web-welcome-hero-teen');
  const enter = page.getByTestId('web-welcome-enter');
  const qualityBackdrop = page.getByTestId('web-welcome-quality-backdrop');
  const qualityWash = page.getByTestId('web-welcome-quality-wash');
  const qualityVignette = page.getByTestId('web-welcome-quality-vignette');
  const qualityRim = page.getByTestId('web-welcome-quality-rim');

  await expect(scene).toBeVisible();
  await expect(hero).toBeVisible();
  await expect(qualityBackdrop).toBeVisible();
  await expect(qualityWash).toBeVisible();
  await expect(qualityVignette).toBeVisible();
  await expect(qualityRim).toBeVisible();
  await expect(page.getByText('Your Se’kret Bip Family', { exact: true })).toBeVisible();
  await expect(page.getByText('Night · Suhana · Sy', { exact: true })).toHaveCount(0);
  await expect(enter).toBeVisible();

  const pointerEvents = await scene.evaluate(node => getComputedStyle(node).pointerEvents);
  expect(pointerEvents).not.toBe('none');

  // Measure the finish layers only after the intentional scene-arrival transform
  // has settled. Comparing them during the scale-in animation creates a false
  // failure because boundingBox() correctly reports the transformed dimensions.
  await expect(page.getByTestId('web-welcome-scene-settled')).toHaveCount(1, { timeout: 5_000 });
  await page.waitForTimeout(100);

  const [sceneBox, backdropBox] = await Promise.all([
    scene.boundingBox(),
    qualityBackdrop.boundingBox(),
  ]);
  expect(sceneBox).toBeTruthy();
  expect(backdropBox).toBeTruthy();
  expect(Math.abs(backdropBox!.width - sceneBox!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(backdropBox!.height - sceneBox!.height)).toBeLessThanOrEqual(1);

  const samples = await readSamples(page);
  expect(samples.length).toBeGreaterThan(5);
  expect(samples.some(sample => sample.opacity < 0.95)).toBe(true);
  expect(samples.some(sample => sample.transform !== 'none' && sample.transform !== 'matrix(1, 0, 0, 1, 0, 0)')).toBe(true);

  const final = samples.at(-1);
  expect(final).toBeTruthy();
  expect(final!.opacity).toBeGreaterThanOrEqual(0.99);

  const dimensions = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.clientWidth + 1);

  await testInfo.attach('teen-front-door-quality-proof.png', {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }),
    contentType: 'image/png',
  });
});

test('reduced motion renders the canonical scene settled from the first sampled frame', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await installArrivalSampler(page);

  await page.goto('/?bipDevAudience=teen', { waitUntil: 'domcontentloaded' });

  const scene = page.getByTestId('web-welcome-scene-arrival');
  await expect(scene).toBeVisible();
  await expect(page.getByTestId('web-welcome-hero-teen')).toBeVisible();
  await expect(page.getByTestId('web-welcome-quality-backdrop')).toBeVisible();
  await expect(page.getByTestId('web-welcome-quality-wash')).toBeVisible();
  await expect(page.getByTestId('web-welcome-quality-vignette')).toBeVisible();
  await expect(page.getByTestId('web-welcome-quality-rim')).toBeVisible();
  await expect(page.getByTestId('web-welcome-scene-settled')).toHaveCount(1);
  await page.waitForTimeout(450);

  const samples = await readSamples(page);
  expect(samples.length).toBeGreaterThan(2);

  for (const key of ['top', 'left', 'width', 'height'] as const) {
    const values = samples.map(sample => sample[key]);
    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(0.5);
  }

  const opacities = samples.map(sample => sample.opacity);
  expect(Math.max(...opacities) - Math.min(...opacities)).toBeLessThanOrEqual(0.001);
  expect(Math.min(...opacities)).toBeGreaterThanOrEqual(0.99);

  const transforms = new Set(samples.map(sample => sample.transform));
  expect(transforms.size).toBe(1);
});

type AudienceMotionSample = {
  audience: 'teen' | 'bip-jr';
  copy: number;
  hero: number;
  cues: number;
};

async function sampleAudienceMotion(page: import('@playwright/test').Page) {
  await page.addInitScript(() => {
    const samples: AudienceMotionSample[] = [];
    (window as typeof window & { __sekretAudienceMotionSamples?: AudienceMotionSample[] })
      .__sekretAudienceMotionSamples = samples;

    const capture = () => {
      const copy = document.querySelector('[data-testid="web-welcome-copy-reveal"]');
      const hero = document.querySelector('[data-testid="web-welcome-hero-reveal"]');
      const cues = document.querySelector('[data-testid="web-welcome-world-cues"]');
      const isJr = document.querySelector('[data-testid="web-welcome-hero-bip-jr"]');
      if (copy && hero && cues) {
        samples.push({
          audience: isJr ? 'bip-jr' : 'teen',
          copy: Number.parseFloat(getComputedStyle(copy).opacity),
          hero: Number.parseFloat(getComputedStyle(hero).opacity),
          cues: Number.parseFloat(getComputedStyle(cues).opacity),
        });
      }
      window.requestAnimationFrame(capture);
    };
    window.requestAnimationFrame(capture);
  });
}

test('canonical teen front door reveals family artwork and switches to Bip Jr without hiding entry', async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 390, height: 844 });
  await sampleAudienceMotion(page);
  await page.goto('/?bipDevAudience=teen', { waitUntil: 'domcontentloaded' });

  await expect(page.getByTestId('web-welcome-hero-teen')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('web-welcome-scene-settled')).toHaveCount(1, { timeout: 10_000 });
  await page.waitForTimeout(700);

  const read = () => page.evaluate(() => (
    window as typeof window & { __sekretAudienceMotionSamples?: AudienceMotionSample[] }
  ).__sekretAudienceMotionSamples ?? []);

  // The mobile canvas renders independent actors instead of a full landscape poster.
  await expect(page.getByTestId('canon-companion-showcase')).toBeVisible();
  await expect(page.getByTestId('family-composition').getByRole('button')).toHaveCount(10);
  await expect(page.getByTestId('web-welcome-hero-safe-area')).toHaveCount(0);
  await page.getByTestId('web-welcome-audience-switch').click();
  await expect(page.getByTestId('web-welcome-hero-bip-jr')).toBeVisible();
  await expect.poll(async () => {
    const samples = (await read()).filter(sample => sample.audience === 'bip-jr');
    return samples.at(-1)?.cues ?? 0;
  }, { timeout: 15_000 }).toBeGreaterThanOrEqual(0.99);
  const jr = (await read()).filter(sample => sample.audience === 'bip-jr');
  expect(jr.length).toBeGreaterThan(4);
  expect(jr[0]!.hero).toBeLessThan(0.5);
  expect(jr.some(sample => sample.hero < 0.95)).toBe(true);
  for (const value of ['copy', 'hero', 'cues'] as const) {
    expect(jr.at(-1)![value]).toBeGreaterThanOrEqual(0.99);
  }
  await expect(page.getByTestId('web-welcome-hero-teen')).toHaveCount(0);
  await expect(page.getByTestId('web-welcome-enter'))
    .toHaveAccessibleName('Bip Jr family welcome — continue to family setup');
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  expect(overflow).toBe(false);
  await testInfo.attach('bip-jr-family-reveal-390x844.png', {
    body: await page.screenshot({ fullPage: true, animations: 'disabled' }),
    contentType: 'image/png',
  });
});

test('reduced motion renders both audience scenes still with working family access', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?bipDevAudience=teen', { waitUntil: 'domcontentloaded' });
  const opacity = () => page.evaluate(() => ['web-welcome-copy-reveal', 'web-welcome-hero-reveal', 'web-welcome-world-cues'].map(id => {
    const node = document.querySelector('[data-testid="' + id + '"]');
    return node ? Number.parseFloat(getComputedStyle(node).opacity) : null;
  }));
  await expect(page.getByTestId('web-welcome-hero-teen')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('canon-companion-showcase')).toBeVisible();
  await expect(page.getByTestId('family-composition').getByRole('button')).toHaveCount(10);
  // Teen keeps fully visible welcome copy; the Jr-only hero and cues are absent.
  await expect(page.getByTestId('web-welcome-copy-reveal')).toBeVisible();
  expect(await opacity()).toEqual([1, null, null]);
  await page.waitForTimeout(450);
  expect(await opacity()).toEqual([1, null, null]);
  await page.getByTestId('web-welcome-audience-switch').click();
  await expect(page.getByTestId('web-welcome-hero-bip-jr')).toBeVisible();
  expect(await opacity()).toEqual([1, 1, 1]);
  await page.waitForTimeout(450);
  expect(await opacity()).toEqual([1, 1, 1]);
  await expect(page.getByTestId('web-welcome-enter')).toBeVisible();
});


test('cold Bip Jr artwork waits for image loading before hero and cues are revealed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 390, height: 844 });

  let heldArtworkRequest = false;
  await page.route(/parent-space-splash.*\.png/i, async route => {
    heldArtworkRequest = true;
    await new Promise(resolve => setTimeout(resolve, 2000));
    await route.continue();
  });

  await page.goto('/?bipDevAudience=bip-jr', { waitUntil: 'domcontentloaded' });
  const hero = page.getByTestId('web-welcome-hero-reveal');
  const cues = page.getByTestId('web-welcome-world-cues');
  await expect(hero).toBeAttached({ timeout: 30_000 });
  await page.waitForTimeout(950);

  expect(heldArtworkRequest, 'the cold image asset must be intercepted for this test to prove load gating').toBe(true);
  const getOpacity = (target: typeof hero) => target.evaluate(node => Number.parseFloat(getComputedStyle(node).opacity));
  expect(await getOpacity(hero)).toBeLessThan(0.05);
  expect(await getOpacity(cues)).toBeLessThan(0.05);
  await expect(page.getByTestId('web-welcome-enter')).toBeVisible();

  await expect.poll(() => getOpacity(hero), { timeout: 15_000 }).toBeGreaterThanOrEqual(0.99);
  await expect.poll(() => getOpacity(cues), { timeout: 15_000 }).toBeGreaterThanOrEqual(0.99);
});


// Give each viewport a fresh page and its own normal Playwright time budget.
for (const width of [320, 375, 390, 430, 768]) {
  test(`family welcome keeps every actor introduction target unobstructed at ${width}px`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/?bipDevAudience=teen', { waitUntil: 'domcontentloaded' });
    const stage = page.getByTestId('family-composition');
    await expect(stage).toBeVisible({ timeout: 30_000 });
    const cards = stage.getByRole('button');
    await expect(cards).toHaveCount(10);
    await expect(stage.getByText('Dad', { exact: true })).toHaveCount(0);
    const stageBox = (await stage.boundingBox())!;
    const boxes = await cards.evaluateAll(nodes => nodes.map(node => {
      const r = node.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }));
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i]!;
      expect(a.left).toBeGreaterThanOrEqual(stageBox.x - 1);
      expect(a.right).toBeLessThanOrEqual(stageBox.x + stageBox.width + 1);
      expect(a.top).toBeGreaterThanOrEqual(stageBox.y - 1);
      expect(a.bottom).toBeLessThanOrEqual(stageBox.y + stageBox.height + 1);
      for (const b of boxes.slice(i + 1)) {
        const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        expect(overlap, 'family introduction targets must not cover each other at width ' + width).toBe(false);
      }
    }
    await expect(page.getByTestId('web-welcome-enter')).toBeVisible();
    for (const [id, label] of [['dad','Dad'],['mom','Mom'],['sy','Sy'],['night','Night'],['suhana','Suhana'],['cloud','Cloud'],['bip-jr-1','The Spark'],['bip-jr-2','The Giggle'],['bip-jr-3','The Dreamer'],['bip-jr-4','The Explorer']]) {
      const member = stage.getByTestId('family-member-'+id);
      await member.click();
      await expect(member).toHaveAttribute('aria-pressed','true');
      await expect(page.getByTestId('canon-companion-detail')).toContainText(label);
      await page.getByTestId('canon-companion-close').click();
      await expect(page.getByTestId('canon-companion-detail')).toHaveCount(0);
    }
  });
}
