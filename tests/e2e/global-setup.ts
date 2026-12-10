import type {FullConfig} from '@playwright/test';

/**
 * Warms the dev server before the suite starts.
 *
 * `next dev` compiles a route the first time it is asked for, and that first
 * compile can take twenty seconds. With four workers that cost lands inside
 * whichever test asked first, and it lands on all four at once — which looks
 * exactly like a broken sign-in and is why this suite used to need two runs to
 * go green after a wide edit.
 *
 * So ask for every route once, in parallel, before any test has a clock
 * running. Signed out, these mostly answer 307 to /login; a redirect from a
 * layout guard still compiles the page behind it, which is the point. Nothing
 * here asserts: a route that fails to warm fails properly in its own test.
 */

const ROUTES = [
  '/login',
  '/sa/login',
  '/change-password',
  '/s',
  '/s/syllabus',
  '/s/syllabus/SCI-1',
  '/s/practice',
  '/s/practice/mocks',
  '/s/bookmarks',
  '/f',
  '/f/students',
  '/f/batches',
  '/f/content',
  '/f/questions',
  '/sa',
  '/sa/faculty',
  '/sa/syllabus',
  '/api/health',
  // Route handlers too. A GET to an upload endpoint answers 405 and a slips
  // token that does not exist answers 404 — both compile the route, which is
  // all this is for. The slips PDF is the one that used to lose a race: it
  // compiles pdf-lib on first use, inside a test holding a download open.
  '/api/templates/students',
  '/api/templates/syllabus',
  '/api/templates/questions',
  '/api/students/slips/warm-up',
  '/api/content/warm-up',
  '/api/content/upload',
  '/api/content/bulk',
  '/api/questions/upload',
];

export default async function globalSetup(config: FullConfig): Promise<void> {
  const baseUrl =
    process.env.E2E_BASE_URL ?? `http://127.0.0.1:${Number(process.env.E2E_PORT ?? 3000)}`;
  void config;

  const started = Date.now();
  await Promise.all(
    ROUTES.map(async (route) => {
      try {
        await fetch(`${baseUrl}${route}`, {
          redirect: 'manual',
          signal: AbortSignal.timeout(120_000),
        });
      } catch {
        // A server that is not up yet, or a route that errors, is the business
        // of the test that needs it.
      }
    }),
  );

  // Printed, not logged: on a cold server this takes the better part of a
  // minute, and a silent pause before the first test reads as a hang.
  // eslint-disable-next-line no-console
  console.log(`warmed ${ROUTES.length} routes in ${Math.round((Date.now() - started) / 1000)}s`);
}
