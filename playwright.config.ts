import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';
import { resolvePlaywrightExecutablePath } from './scripts/playwright-executable.mjs';

const PORT = 4173;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const executablePath = resolvePlaywrightExecutablePath();
// Exact-head privacy gates already export dist; exercise that artifact instead
// of rebuilding an unrelated lazy development bundle during browser proof.
const useExportedWeb = process.env.BIP_PLAYWRIGHT_EXPORTED_WEB === '1';
const artifactDir = process.env.PLAYWRIGHT_ARTIFACT_DIR
  ? path.resolve(process.env.PLAYWRIGHT_ARTIFACT_DIR)
  : null;
const controlRoomSkipReporter = path.resolve('./scripts/control-room-playwright-skip-reporter.mjs');

export default defineConfig({
  testDir: './e2e',
  // Room production specs run in playwright.room.config.ts, not the default suite.
  testIgnore: [
    '**/rooms/**',
    '**/production-smoke.spec.ts',
    '**/production-password-recovery.spec.ts',
    '**/production-auth-reachability.spec.ts',
    '**/production-audience-journeys.spec.ts',
    '**/production-public-front-door.spec.ts',
    '**/production-signup-transport.spec.ts',
    // Separate opted-in live-proof lanes must not silently skip in local smoke.
    '**/live-onboarding-email.spec.ts',
    '**/live-family-authority.spec.ts',
    '**/controlled-account-cloud-comfort.spec.ts',
    '**/controlled-account-session-continuity.spec.ts',
  ],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: artifactDir
    ? [
        ['line'],
        ['json', { outputFile: path.join(artifactDir, 'results.json') }],
        ['html', { open: 'never', outputFolder: path.join(artifactDir, 'html') }],
        [controlRoomSkipReporter],
      ]
    : process.env.CI
      ? [['line'], ['html', { open: 'never' }], [controlRoomSkipReporter]]
      : [['html'], [controlRoomSkipReporter]],
  outputDir: artifactDir ? path.join(artifactDir, 'test-results') : undefined,
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(executablePath ? { launchOptions: { executablePath } } : {}),
      },
    },
  ],
  webServer: {
    command: useExportedWeb
      ? `npx expo serve --port ${PORT}`
      : `npx expo start --web --port ${PORT}`,
    stdout: 'pipe',
    stderr: 'pipe',
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      EXPO_PUBLIC_SUPABASE_URL: '',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: '',
    },
  },
});
