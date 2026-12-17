import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { releaseProbeUrl, verifyReleaseIdentity } from './release-identity.mjs';

type Surface = {
  name: string;
  kind: 'browser' | 'frontend-marker' | 'api-health';
  origin: string;
  allowedFinalOrigins?: string[];
  required?: boolean;
};

type DomainContract = { schemaVersion: number; project: string; mode: string; surfaces: Surface[] };

const contract = JSON.parse(
  readFileSync(resolve(process.cwd(), 'config/domain-authority.json'), 'utf8'),
) as DomainContract;
const surfaces = contract.surfaces.filter((s) => s.required !== false || process.env.DOMAIN_INCLUDE_OPTIONAL === '1');
const expectedSha = process.env.DOMAIN_VERIFIED_COMMIT;
if (!expectedSha || !/^[a-f0-9]{40}$/.test(expectedSha)) {
  throw new Error('Set DOMAIN_VERIFIED_COMMIT to the full current main commit before running domain proof');
}

test('domain contract is exact-production scoped', () => {
  expect(contract.schemaVersion).toBe(1);
  expect(contract.project).toBe('sekret-bip');
  expect(contract.mode).toBe('production');
  expect(expectedSha).toMatch(/^[a-f0-9]{40}$/);
  expect(surfaces.flatMap((s) => s.kind === 'browser' ? [] : [releaseProbeUrl(s.kind, s.origin)]))
    .toEqual([
      'https://sekretbip.net/.well-known/sekret-release.json',
      'https://app.sekretbip.net/.well-known/sekret-release.json',
      'https://api.sekretbip.net/health',
    ]);
});

for (const surface of surfaces) {
  test(`${surface.name} matches declared domain authority`, async ({ page, request }) => {
    if (surface.kind === 'browser') {
      const response = await page.goto(surface.origin, { waitUntil: 'domcontentloaded' });
      expect(response, `${surface.origin} returned no navigation response`).not.toBeNull();
      expect(response?.ok(), `${surface.origin} must be reachable`).toBe(true);
      expect(surface.allowedFinalOrigins ?? [surface.origin]).toContain(new URL(page.url()).origin);
      expect((await page.locator('body').innerText()).slice(0, 2000))
        .not.toMatch(/Error\s+5(?:00|02|03|04|20|21|22|23|24|25|26)/i);
      return;
    }
    const url = releaseProbeUrl(surface.kind, surface.origin);
    const response = await request.get(url, { maxRedirects: 0 });
    expect(response.ok(), `${url} returned ${response.status()}`).toBe(true);
    verifyReleaseIdentity({ surface: surface.kind, origin: surface.origin, expectedSha,
      payload: await response.json() });
  });
}
