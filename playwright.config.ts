import { defineConfig } from '@playwright/test';

/** Starts its own copy of the site with fresh demo data, and opens it in the installed Chrome. */
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'tmp/e2e',
  reporter: 'list',
  fullyParallel: true,
  workers: 4,
  // Generous, because the functions start on their first call
  timeout: 90_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: 'http://localhost:4200',
    channel: 'chrome',
    actionTimeout: 20_000,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run dev:emulator',
    url: 'http://localhost:4200',
    timeout: 300_000, // The first start also downloads the emulators
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
  },
});
