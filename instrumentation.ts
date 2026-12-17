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
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const {getEnv} = await import('./lib/env');
  getEnv();
}
