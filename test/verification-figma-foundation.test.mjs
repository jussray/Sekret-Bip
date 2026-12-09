import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('verification states and route targets remain explicit', async () => {
  const source = await read('src/services/verificationState.ts');
  for (const state of [
    'UNVERIFIED',
    'PENDING_PARENT',
    'PENDING_TRUSTED_ADULT',
    'LIMITED_MODE',
    'VERIFIED_TEEN',
    'EXPIRED',
    'MANUAL_REVIEW',
    'SUSPENDED',
  ]) {
    assert.match(source, new RegExp(state));
  }
  assert.match(source, /getVerificationRouteTarget/);
  assert.match(source, /canUnlockSocial/);
});

test('Figma foundation contains required first screens', async () => {
  const source = await read('src/constants/figmaFrames.ts');
  for (const key of [
    'welcome',
    'teenOnboarding',
    'parentOnboarding',
    'limitedMode',
    'parentLinkVerify',
    'emergencyAlert',
    'parentDoorbell',
    'profile',
  ]) {
    assert.match(source, new RegExp(key));
  }
});

test('Figma foundation covers the terminal verification states the guard routes to', async () => {
  const source = await read('src/constants/figmaFrames.ts');
  // decideRouteAccess redirects MANUAL_REVIEW and SUSPENDED to these routes,
  // so the design contract must define a frame for each.
  assert.match(source, /key: 'manualReview'/);
  assert.match(source, /route: '\/\(safety\)\/manual-review'/);
  assert.match(source, /key: 'suspended'/);
  assert.match(source, /route: '\/\(auth\)\/suspended'/);
});

test('tracked Figma package is installable without ignored scratch files', async () => {
  const manifest = JSON.parse(await read('tools/figma-plugin/manifest.json'));
  assert.equal(manifest.id, 'bip-vibe-system-001');
  assert.equal(manifest.main, 'code.js');
  assert.deepEqual(manifest.editorType, ['figma']);
  assert.match(await read('tools/figma-plugin/character-canon.svg'), /<svg\b/);
  await assert.rejects(read('figma/code.js'), { code: 'ENOENT' });
  await assert.rejects(read('figma/manifest.json'), { code: 'ENOENT' });
});

test('local Figma plugin builds the terminal-state frames matching the contract', async () => {
  const manifest = JSON.parse(await read('tools/figma-plugin/manifest.json'));
  assert.equal(manifest.main, 'code.js');
  const plugin = await read(`tools/figma-plugin/${manifest.main}`);
  // Frame names mirror FIGMA_FRAME_SPECS so design output maps to the contract.
  assert.match(plugin, /Bip \/ Safety \/ Manual Review \/ Night/);
  assert.match(plugin, /Bip \/ Auth \/ Suspended \/ Night/);
  assert.match(plugin, /\/\(safety\)\/manual-review/);
  assert.match(plugin, /\/\(auth\)\/suspended/);
  assert.match(plugin, /buildVerifyFrame/);
});

test('design system documents privacy boundaries', async () => {
  const source = await read('docs/FIGMA_SCREEN_SYSTEM.md');
  assert.match(source, /No open stranger DMs/);
  assert.match(source, /Public Circle identity never falls back to real account identity/);
  assert.match(source, /Parents never receive journal text/);
});

test('Figma plugin reports a fixed failure and closes without exposing the original error', async () => {
  const source = await read('tools/figma-plugin/code.js');
  const messages = [];
  const diagnostics = [];
  let closes = 0;
  await runInNewContext(source, {
    figma: {
      createFrame() { throw new Error('private fixture detail'); },
      notify(message) { messages.push(message); },
      closePlugin() { closes++; },
    },
    console: { error(message) { diagnostics.push(message); } },
  });
  assert.deepEqual(messages, ['Could not create Bip frames. Try running the plugin again.']);
  assert.deepEqual(diagnostics, ['BIP_FIGMA_FRAME_BUILD_FAILED']);
  assert.equal(closes, 1);
});
