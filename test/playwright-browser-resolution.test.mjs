import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  PLAYWRIGHT_CHROMIUM_FALLBACKS,
  choosePlaywrightExecutablePath,
} from '../scripts/playwright-executable.mjs';

const configs = [
  'playwright.config.ts',
  'playwright.config.mjs',
  'playwright.production.config.ts',
  'playwright.founder-preview.config.ts',
  'playwright.live-onboarding.config.ts',
  'playwright.founder-operator.config.ts',
  'playwright.controlled-account.config.ts',
];

const automaticallyTriggeredConsumers = [
  '.github/workflows/product-design-playwright-proof.yml',
  '.github/workflows/comfort-mode-gate.yml',
  '.github/workflows/cloud-thoughts-gate.yml',
  '.github/workflows/front-door-gate.yml',
  '.github/workflows/production-gate-contract.yml',
  '.github/workflows/deploy-cloudflare.yml',
  '.github/workflows/controlled-account-cloud-comfort.yml',
  '.github/workflows/founder-operator-exact-head.yml',
  '.github/workflows/live-signup-proof.yml',
];

const resolverPath = 'scripts/playwright-executable.mjs';

test('all Playwright configs use the shared browser resolver', async () => {
  for (const configPath of configs) {
    const source = await readFile(new URL(`../${configPath}`, import.meta.url), 'utf8');
    assert.match(source, /resolvePlaywrightExecutablePath/);
    assert.doesNotMatch(source, /sandboxChromium/);
  }
});

// Inspect only automatic event sections; comments, manual inputs and job text
// cannot satisfy this contract. The current workflows use block path lists.
function watchesSharedResolver(source) {
  const triggers = source.match(/^on: *\n((?:[ \t]+[^\n]*\n|\n)*)/m)?.[1] ?? '';
  const events = [...triggers.matchAll(/^ {2}(pull_request|push): *\n((?: {4,}[^\n]*\n|\n)*)/gm)];
  return events.some(([, , body]) => {
    if (/^ {4}paths-ignore:/m.test(body)) return false;
    if (!/^ {4}paths:/m.test(body)) return true;
    const paths = body.match(/^ {4}paths: *\n((?: {6,}[^\n]*\n)*)/m)?.[1] ?? '';
    const entries = paths.split('\n').map((line) => {
      const value = line.match(/^ {6}- (?:'([^']+)'|"([^"]+)"|(\S+)) *(?:#.*)?$/);
      return value?.[1] ?? value?.[2] ?? value?.[3];
    });
    // An exclusion glob can override an earlier include. Require an
    // unambiguous exact path rather than guessing at glob precedence.
    return entries.includes(resolverPath) && !entries.some((entry) => entry?.startsWith('!'));
  });
}

test('every automatic consumer watches the shared resolver', async () => {
  for (const workflowPath of automaticallyTriggeredConsumers) {
    const source = await readFile(new URL(`../${workflowPath}`, import.meta.url), 'utf8');
    assert.equal(
      watchesSharedResolver(source),
      true,
      `${workflowPath} must run when ${resolverPath} changes`,
    );
  }
});

test('resolver trigger contract recognizes an all-path PR and an exact filtered path', () => {
  assert.equal(watchesSharedResolver('on:\n  pull_request:\n    branches: [main]\n'), true);
  assert.equal(watchesSharedResolver("on:\n  push:\n    paths:\n      - 'scripts/playwright-executable.mjs'\n"), true);
});

test('resolver trigger contract rejects filtered, ignored, manual-only, or comment-only paths', () => {
  assert.equal(watchesSharedResolver('on:\n  pull_request:\n    paths:\n      - app/**\n  workflow_dispatch:\n    paths:\n      - scripts/playwright-executable.mjs\n'), false);
  assert.equal(watchesSharedResolver('on:\n  push:\n    paths-ignore:\n      - scripts/playwright-executable.mjs\n'), false);
  assert.equal(watchesSharedResolver("on:\n  push:\n    paths:\n      - scripts/playwright-executable.mjs\n      - '!scripts/**'\n"), false);
  assert.equal(watchesSharedResolver('on:\n  workflow_dispatch:\n\njobs:\n  test:\n    run: node scripts/playwright-executable.mjs\n'), false);
  assert.equal(watchesSharedResolver('on:\n  pull_request:\n    paths:\n      # - scripts/playwright-executable.mjs\n      - app/**\n'), false);
});

test('explicit browser override remains highest authority', () => {
  const resolved = choosePlaywrightExecutablePath({
    explicitPath: '/custom/chromium',
    managedPath: '/managed/chromium',
    exists: () => true,
  });
  assert.equal(resolved, '/custom/chromium');
});

test('installed version-matched Playwright browser wins over host fallbacks', () => {
  const existing = new Set(['/managed/chromium', ...PLAYWRIGHT_CHROMIUM_FALLBACKS]);
  const resolved = choosePlaywrightExecutablePath({
    managedPath: '/managed/chromium',
    exists: (candidate) => existing.has(candidate),
  });
  assert.equal(resolved, '/managed/chromium');
});

test('host fallback is used only when Playwright-managed browser is unavailable', () => {
  const existing = new Set(['/usr/bin/chromium']);
  const resolved = choosePlaywrightExecutablePath({
    managedPath: '/managed/missing',
    exists: (candidate) => existing.has(candidate),
  });
  assert.equal(resolved, '/usr/bin/chromium');
});

test('no override leaves browser selection to Playwright when no managed browser or fallback exists', () => {
  const resolved = choosePlaywrightExecutablePath({
    managedPath: '/managed/missing',
    exists: () => false,
  });
  assert.equal(resolved, undefined);
});
