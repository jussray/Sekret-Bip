#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolvePlaywrightExecutablePath } from './playwright-executable.mjs';

const require = createRequire(import.meta.url);

export function ensurePlaywrightBrowser({
  resolveBrowser = resolvePlaywrightExecutablePath,
  findCli = () => require.resolve('@playwright/test/cli'),
  execute = execFileSync,
} = {}) {
  if (resolveBrowser()) return;
  execute(process.execPath, [findCli(), 'install', 'chromium', '--no-shell'], { stdio: 'inherit' });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  ensurePlaywrightBrowser();
}
