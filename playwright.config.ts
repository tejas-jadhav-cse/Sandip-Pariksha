import {defineConfig, devices} from '@playwright/test';

/**
 * The specs talk to the same database the app does, so the test process needs
 * the same `.env`. Next loads it for the server; node's own loader does it
 * here, with no extra dependency. Anything already in the environment wins, so
 * CI keeps control.
 */
if (!process.env.DATABASE_URL) {
  try {
    process.loadEnvFile();
  } catch {
    // No .env file: CI is expected to provide the variables itself.
  }
}

const PORT = Number(process.env.E2E_PORT ?? 3000);
const BASE_URL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;
const REALTIME_PORT = Number(process.env.REALTIME_PORT ?? 4000);

export default defineConfig({
  testDir: './tests/e2e',
  // Compiles every route once before the clocks start; see the file for why.
  globalSetup: './tests/e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // Two, not one per core: the suite runs against `next dev`, a single process
  // that compiles a route the first time it is asked for. Eight workers all
  // waiting on the same compile made sign-in look broken when it was only
  // queued; four held until the question-bank specs started uploading
  // workbooks, and then it was sign-in that timed out again, in other specs.
  // The ceiling is the dev server's throughput, so the fix is fewer callers.
  workers: process.env.CI ? 1 : 2,
  // Argon2id is deliberately slow, and on top of a first-request compile a
  // sign-in can take several seconds on a cold dev server. These timeouts are
  // about the dev server, not about what the app owes a student in the lab —
  // that budget lives in the load test (spec §16).
  timeout: 60_000,
  expect: {timeout: 15_000},
  reporter: process.env.CI ? [['github'], ['html', {open: 'never'}]] : [['list']],
  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
  },
  projects: [
    {
      // Exam screens are desktop-only (spec §10): 1280x800 is the default surface.
      name: 'desktop-chromium',
      use: {...devices['Desktop Chrome'], viewport: {width: 1280, height: 800}},
      // The mirror of the rule below. A spec that sets its own phone viewport
      // learns nothing from a second run in a desktop window.
      testIgnore: /.*\.mobile\.spec\.ts/,
    },
    {
      // Learning pages must stay usable on a phone (spec §1).
      name: 'mobile-chrome',
      use: {...devices['Pixel 7']},
      testIgnore: /.*\.desktop\.spec\.ts/,
    },
  ],
  // The live-exam spec needs the Socket.IO server as well as the web app
  // (spec §15). It reuses one that is already up, so a developer with
  // `pnpm realtime:start` running in a terminal is not fighting Playwright
  // for port 4000.
  webServer: process.env.E2E_BASE_URL
    ? [
        {
          command: 'pnpm realtime:start',
          url: `http://127.0.0.1:${REALTIME_PORT}/rt/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
        },
      ]
    : [
        {
          command: `pnpm dev --port ${PORT}`,
          url: BASE_URL,
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
        },
        {
          command: 'pnpm realtime:start',
          url: `http://127.0.0.1:${REALTIME_PORT}/rt/health`,
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
        },
      ],
});
