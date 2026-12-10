import {getRedis, createRedisConnection} from '../redis';
import {logger} from '../logger';
import type {IntegrityFeedItem} from './protocol';

/**
 * How an integrity event gets from wherever it was recorded to the control
 * room (spec §11, §15).
 *
 * The student's browser reports over HTTP, because the warning count is the
 * one thing in an exam that must survive a dropped websocket — so the event
 * is written by the WEB process. The teacher watching is connected to the
 * REALTIME process. Neither can reach the other's sockets, and with the Redis
 * adapter there may be several of each.
 *
 * So the recorder publishes and every realtime instance relays. One path, no
 * matter which process took the event, and a teacher who reloads onto a
 * different instance still sees the feed.
 *
 * The feed is a convenience, not the record: `IntegrityEvent` rows are, and
 * the integrity report after the exam is read from them. A publish that fails
 * is logged and swallowed — an exam must not stop because a teacher's live
 * feed missed a line.
 */

export const INTEGRITY_CHANNEL = 'live:integrity';

export interface IntegrityBroadcast extends IntegrityFeedItem {
  liveExamId: string;
}

export async function publishIntegrity(item: IntegrityBroadcast): Promise<void> {
  try {
    await getRedis().publish(INTEGRITY_CHANNEL, JSON.stringify(item));
  } catch (error: unknown) {
    logger.warn('live.integrity_publish_failed', {
      liveExamId: item.liveExamId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Listens for events published anywhere, on a connection of its own.
 *
 * A Redis client in subscribe mode cannot run ordinary commands, and the two
 * the Socket.IO adapter holds are already spoken for.
 */
export function subscribeIntegrity(onItem: (item: IntegrityBroadcast) => void): () => void {
  const client = createRedisConnection();

  void client.subscribe(INTEGRITY_CHANNEL).catch((error: unknown) => {
    logger.error('live.integrity_subscribe_failed', {
      error: error instanceof Error ? error.message : String(error),
    });
  });

  client.on('message', (channel, payload) => {
    if (channel !== INTEGRITY_CHANNEL) return;
    try {
      onItem(JSON.parse(payload) as IntegrityBroadcast);
    } catch {
      // A message this process cannot read is not worth a crash mid-exam.
    }
  });

  return () => void client.quit().catch(() => undefined);
}
