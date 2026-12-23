import { expect, test } from '@playwright/test';


test('reduced-motion mode keeps real Room discovery glow static and hotspots operable', async ({page}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  await page.goto('/(teen)/room');
  await expect(page.getByRole('button', {name:'Customize your room in VibeLab'})).toBeVisible({timeout:30_000});
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true);
  const target = page.getByRole('button', { name: 'Journal 📖', exact: true });
  await expect(target).toBeVisible();
  const glow = target.locator(':scope > :first-child');
  await expect(glow).toBeVisible();
  await expect.poll(async () => Number(await glow.evaluate(n=>getComputedStyle(n).opacity))).toBeCloseTo(0.275,2);
  const samples = await glow.evaluate(async (node) => {
    const read = () => { const s=getComputedStyle(node); return [s.opacity,s.transform,s.pointerEvents]; };
    const values: string[][] = [];
    for(let i=0;i<5;i++) {
      values.push(read());
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    return values;
  });
  expect(samples.every(v=>JSON.stringify(v)===JSON.stringify(samples[0]))).toBe(true);
  expect(samples[0][2]).toBe('none');
  await expect.poll(async () => Number(await glow.evaluate(n=>getComputedStyle(n).opacity)), {timeout:10000}).toBe(0);
  const before = page.url();
  await target.click();
  await expect.poll(() => page.url(),{timeout:6000}).not.toBe(before);
});
