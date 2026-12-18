import type {Instrumentation} from 'next';

/**
 * Runs once when the Next.js server starts (Phase 2 §G2.4).
 *
 * The environment is otherwise read lazily, on the first request that needs
 * it — which in production would mean a server that starts, passes its health
 * check for a moment and then fails a student's sign-in. Reading it here makes
 * a missing secret or a leftover placeholder stop the container at boot, where
 * `deploy.sh` sees it and rolls back.
 */
export async function register(): Promise<void> {
  // The import must sit inside this block, not after an early return: only
  // then does Next drop it from the edge bundle, where webpack cannot
  // resolve the `node:` modules it pulls in.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const {getEnv} = await import('./lib/env');
    getEnv();
  }
}

/**
 * Every unhandled server error in the web app — a page, a route handler, a
 * server action — goes to the log and the System page's error table, with
 * the route pattern, the method and the request ID Caddy stamped on the
 * request (Phase 2 §G4.5, D-135). Next calls this for real errors only; a
 * `redirect()` or `notFound()` is not one.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  // Inside the block for the same reason as in register().
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // Prerendering at build time has no database to write to.
    if (process.env.NEXT_PHASE === 'phase-production-build') return;

    const {recordServerError} = await import('./lib/server-errors');
    const header = request.headers['x-request-id'];
    const digest =
      error && typeof error === 'object' && 'digest' in error && typeof error.digest === 'string'
        ? error.digest
        : null;

    await recordServerError({
      service: 'web',
      route: `${context.routeType}:${context.routePath}`,
      method: request.method,
      requestId: Array.isArray(header) ? header[0] : header,
      digest,
      error,
    });
  }
};
