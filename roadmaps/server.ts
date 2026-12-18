import {createServer} from 'node:http';
import {loadDotEnv} from '../lib/load-dotenv';
import {getEnv} from '../lib/env';
import {logger} from '../lib/logger';
import {getObject, pingS3} from '../lib/s3';
import {diskCheck, diskUsage, healthBody, healthHttpStatus, timed} from '../lib/health/checks';
import {handleRoadmapRequest, maskToken} from './handler';

// Must run before getEnv(), which reads process.env lazily on first call.
loadDotEnv();
// Production sets it per container; a developer's process gets its own name in the log too.
process.env.SERVICE_ROLE ??= 'roadmaps';

/**
 * The roadmap origin (M10A §6).
 *
 * A separate process on a separate host whose only job is to hand back the
 * files of one uploaded roadmap. It exists because those files are **not
 * ours**: a teacher's export runs its own scripts, and the one reliable way
 * to stop a page reaching our cookies, our DOM or another student is to put
 * it somewhere that has no relationship with us at all.
 *
 * It therefore never sees our session cookie and does not want to — a signed
 * ticket in the path says which asset the caller was allowed to open — and it
 * never touches the database, because the storage key is
 * `<assetId>/<revision>/…` by construction.
 *
 * Every rule it enforces lives in `handler.ts`, which is tested without a
 * socket. This file is the socket.
 */

const PORT = Number(process.env.ROADMAP_PORT ?? 3101);
const env = getEnv();
const appOrigin = env.APP_URL.replace(/\/$/, '');

/**
 * Storage is the one dependency this server has (no database, no Redis —
 * G2 gives it neither), plus the disk (Phase 2 §G4.1).
 */
async function health(strict: boolean) {
  const [storage, disk] = await Promise.all([timed(pingS3), diskUsage()]);
  const body = healthBody('roadmaps', {storage, disk: diskCheck(disk)});
  return {status: healthHttpStatus(body, strict), body};
}

const server = createServer(async (request, response) => {
  const path = request.url ?? '/';

  const result = await handleRoadmapRequest(
    {method: request.method ?? 'GET', path},
    {secret: env.SESSION_SECRET, appOrigin, readObject: getObject, health},
  );

  if (result.status >= 400) {
    logger.warn('roadmap_origin.refused', {
      status: result.status,
      reason: result.reason,
      method: request.method,
      // The ticket is masked before anything is written down (§6).
      path: maskToken(path),
    });
  }

  response.writeHead(result.status, result.headers);
  response.end(result.body === null ? undefined : Buffer.from(result.body as Uint8Array | string));
});

server.listen(PORT, () => {
  logger.info('roadmap_origin.listening', {port: PORT, appOrigin});
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    logger.info('roadmap_origin.stopping', {signal});
    server.close(() => process.exit(0));
  });
}
