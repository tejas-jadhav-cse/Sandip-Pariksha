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
  '/s/tests',
  '/s/tests/build',
  '/s/live',
  '/s/bookmarks',
  // Dynamic student routes. The id is nonsense and they answer 404 or a
  // redirect, which compiles them all the same — and that is the point: the
  // practice runner took twenty seconds to compile inside the test that first
  // pushed to it, which reads exactly like a button that did nothing.
  '/s/practice/session?chapter=SCI-1',
  '/s/exam/warm-up',
  '/s/result/warm-up',
  '/s/review/warm-up',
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
  // The exam API. These are POST-only and answer 405 to a GET, which is all
  // this is for: the submit route pulls in the whole scoring engine and took
  // twelve seconds to compile inside the test that first asked for it.
  '/api/attempts/warm-up/save',
  '/api/attempts/warm-up/events',
  '/api/attempts/warm-up/submit',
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
