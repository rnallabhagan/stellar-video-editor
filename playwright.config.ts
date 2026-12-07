import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the built package (run `yarn build` first, or
 * `yarn e2e`). One worker: the tests share the servers' request log.
 * WebKit and Firefox run too with E2E_WEBKIT=1 / E2E_FIREFOX=1
 * (`npx playwright install webkit firefox`).
 */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/.results',
  timeout: 120_000,
  expect: { timeout: 30_000 },
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4310',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    ...(process.env.E2E_WEBKIT
      ? [{ name: 'webkit', use: { ...devices['Desktop Safari'] } }]
      : []),
    ...(process.env.E2E_FIREFOX
      ? [{ name: 'firefox', use: { ...devices['Desktop Firefox'] } }]
      : []),
  ],
  webServer: {
    command: 'node e2e/server.ts',
    url: 'http://localhost:4310/harness.js',
    reuseExistingServer: !process.env.CI,
    stdout: 'ignore',
  },
});
