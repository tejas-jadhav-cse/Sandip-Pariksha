import {getRedis} from './redis';
import {logger} from './logger';

/**
 * Is the background worker running? (spec §16, DECISIONS.md D-56.)
 *
 * The worker writes a key with a short TTL every few seconds; anything that
 * wants to know reads it. If the key is gone the worker is gone, and two
 * things a college depends on have quietly stopped: papers whose browser has
 * closed are no longer auto-submitted, and uploaded PDFs are no longer being
 * read for search.
 *
 * The web process can cover the first of those by itself (`expireIfDue`), so
 * a stopped worker is not a disaster — but it is something faculty must be
 * told rather than left to discover after an exam.
 */

const KEY = 'worker:heartbeat';

/** Written every `HEARTBEAT_EVERY_MS`, expires after `HEARTBEAT_TTL_S`. */
export const HEARTBEAT_EVERY_MS = 15_000;
export const HEARTBEAT_TTL_S = 60;

export interface WorkerHeartbeat {
  at: string;
  pid: number;
  queues: string[];
}

export async function writeHeartbeat(beat: WorkerHeartbeat): Promise<void> {
  try {
    await getRedis().set(KEY, JSON.stringify(beat), 'EX', HEARTBEAT_TTL_S);
  } catch (error) {
    // A worker that cannot write its heartbeat still processes jobs; losing
    // the beat must not take the process down with it.
    logger.warn('worker.heartbeat_failed', {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export interface WorkerStatus {
  /** False when the key is missing, unreadable, or Redis is unreachable. */
  alive: boolean;
  lastSeenAt: string | null;
  /** Seconds since the last beat, where there was one. */
  ageSeconds: number | null;
}

export async function readWorkerStatus(): Promise<WorkerStatus> {
  try {
    const raw = await getRedis().get(KEY);
    if (!raw) return {alive: false, lastSeenAt: null, ageSeconds: null};

    const beat = JSON.parse(raw) as Partial<WorkerHeartbeat>;
    const at = typeof beat.at === 'string' ? beat.at : null;
    const age = at ? Math.round((Date.now() - new Date(at).getTime()) / 1000) : null;

    return {alive: true, lastSeenAt: at, ageSeconds: age};
  } catch {
    // Redis down reads the same as worker down, and for the people who need
    // telling it means the same thing: the background jobs are not running.
    return {alive: false, lastSeenAt: null, ageSeconds: null};
  }
}
