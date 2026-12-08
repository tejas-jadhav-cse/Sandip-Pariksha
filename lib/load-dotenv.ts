/**
 * Loads `.env` for the standalone Node processes (realtime, worker, scripts).
 *
 * Next.js loads `.env` itself, so the web app never calls this. Under docker
 * compose the environment is supplied by the orchestrator and the missing
 * file is expected.
 */
export function loadDotEnv(path = '.env'): void {
  const loader = (process as NodeJS.Process & {loadEnvFile?: (p?: string) => void}).loadEnvFile;
  if (typeof loader !== 'function') return;
  try {
    loader.call(process, path);
  } catch {
    // No .env on disk: the environment is already populated (docker, CI).
  }
}
