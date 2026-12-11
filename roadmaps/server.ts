import {createServer} from 'node:http';
import {loadDotEnv} from '../lib/load-dotenv';
import {getEnv} from '../lib/env';
import {logger} from '../lib/logger';
import {getObject} from '../lib/s3';
import {handleRoadmapRequest, maskToken} from './handler';

// Must run before getEnv(), which reads process.env lazily on first call.
loadDotEnv();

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

const server = createServer(async (request, response) => {
  const path = request.url ?? '/';

  const result = await handleRoadmapRequest(
    {method: request.method ?? 'GET', path},
    {secret: env.SESSION_SECRET, appOrigin, readObject: getObject},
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
