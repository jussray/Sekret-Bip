import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ensurePlaywrightBrowser } from '../scripts/ensure-playwright-browser.mjs';

test('ordinary local e2e reuses the shared resolved browser without a download', () => {
  const never = () => assert.fail('A resolved browser must not execute an installer');
  ensurePlaywrightBrowser({ resolveBrowser: () => '/installed/chromium', findCli: never, execute: never });
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
  assert.equal(manifest.scripts['pretest:e2e'], 'node scripts/ensure-playwright-browser.mjs');
});

test('missing Chromium calls only the installed Playwright CLI and surfaces failures', () => {
  const failure = new Error('installation failed');
  assert.throws(() => ensurePlaywrightBrowser({
    resolveBrowser: () => undefined,
    findCli: () => '/project/node_modules/@playwright/test/cli.js',
    execute(command, args, options) {
      assert.equal(command, process.execPath);
      assert.deepEqual(args, ['/project/node_modules/@playwright/test/cli.js', 'install', 'chromium', '--no-shell']);
      assert.deepEqual(options, { stdio: 'inherit' });
      throw failure;
    },
  }), error => error === failure);
});
