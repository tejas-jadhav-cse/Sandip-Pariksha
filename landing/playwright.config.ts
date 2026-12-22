import {defineConfig, devices} from '@playwright/test';

/**
 * The landing page's own tests (D-167): `pnpm landing:e2e`.
 *
 * They run against a production build of landing/ only — no database, no
 * LMS. The build points its links at a pretend LMS (FAKE_LMS) so a test can
 * see exactly where a button goes without the LMS running.
 */
const PORT = Number(process.env.LANDING_E2E_PORT ?? 3112);
export const FAKE_LMS = 'http://127.0.0.1:3999';

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : 3,
  timeout: 30_000,
  reporter: process.env.CI ? [['github']] : [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    trace: 'on-first-retry',
  },
  projects: [
    {name: 'chromium', use: {...devices['Desktop Chrome'], viewport: {width: 1440, height: 900}}},
  ],
  webServer: {
    command: `pnpm exec next build landing && pnpm exec next start landing --port ${PORT}`,
    // The repo root: `next build landing` names the app by its folder.
    cwd: '..',
    url: `http://127.0.0.1:${PORT}/robots.txt`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    env: {
      NEXT_DIST_DIR: '.next-e2e',
      NEXT_PUBLIC_APP_ORIGIN: FAKE_LMS,
      LANDING_SITE_URL: `http://127.0.0.1:${PORT}`,
    },
  },
});
