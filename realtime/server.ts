import {createServer} from 'node:http';
import {Server} from 'socket.io';
import {createAdapter} from '@socket.io/redis-adapter';
import {loadDotEnv} from '../lib/load-dotenv';
import {getEnv} from '../lib/env';
import {createRedisConnection} from '../lib/redis';
import {logger} from '../lib/logger';

// Must run before getEnv(), which reads process.env lazily on first call.
loadDotEnv();

const env = getEnv();

/**
 * Socket.IO server for live exams (spec §15).
 *
 * M0 brings up the process, the `/live` namespace and the Redis adapter that
 * lets several instances share rooms. The lobby/start/heartbeat/integrity
 * protocol is implemented in M9.
 */
const httpServer = createServer((req, res) => {
  if (req.url === '/health' || req.url === '/rt/health') {
    res.writeHead(200, {'content-type': 'application/json', 'cache-control': 'no-store'});
    res.end(JSON.stringify({ok: true, service: 'realtime', at: new Date().toISOString()}));
    return;
  }
  res.writeHead(404, {'content-type': 'application/json'});
  res.end(JSON.stringify({ok: false, error: 'not_found'}));
});

const io = new Server(httpServer, {
  path: '/rt/socket.io',
  // Browsers reach this through Caddy on the same origin as the web app.
  cors: {origin: env.APP_URL, credentials: true},
  // 300 students per exam, two concurrent exams (spec §15 Capacity).
  pingInterval: 10_000,
  pingTimeout: 20_000,
});

const pubClient = createRedisConnection();
const subClient = pubClient.duplicate();
io.adapter(createAdapter(pubClient, subClient));

const live = io.of('/live');

live.on('connection', (socket) => {
  logger.info('realtime.connection', {socketId: socket.id});

  socket.on('disconnect', (reason) => {
    logger.info('realtime.disconnect', {socketId: socket.id, reason});
  });
});

httpServer.listen(env.REALTIME_PORT, () => {
  logger.info('realtime.listening', {port: env.REALTIME_PORT});
});

async function shutdown(signal: string): Promise<void> {
  logger.info('realtime.shutdown', {signal});
  await io.close();
  await Promise.allSettled([pubClient.quit(), subClient.quit()]);
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
