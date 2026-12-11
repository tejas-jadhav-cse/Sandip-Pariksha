import {logger} from '../logger';
import {getRedis} from '../redis';

/**
 * How far an ingest has got (M10A §3 step 7).
 *
 * A **key with a TTL**, not a pub/sub channel. The difference matters for the
 * screen this feeds: a teacher who uploads six chapters and then reloads the
 * page, or opens it on another machine, needs the value as it stands now —
 * and a channel only carries the next event. The integrity feed in a live
 * exam is published because it is a running log; this is a gauge.
 *
 * It is also only a gauge. `RoadmapAsset.status` is the record, and a render
 * whose progress never appeared still goes LIVE. So every call here fails
 * quietly: an ingest must not break because Redis blinked.
 */

export interface RoadmapProgress {
  percent: number;
  step: string;
  at: number;
}

/** Long enough to outlive a slow render, short enough to forget a dead one. */
const TTL_SECONDS = 30 * 60;

function key(assetId: string): string {
  return `roadmap:progress:${assetId}`;
}

export async function setProgress(assetId: string, percent: number, step: string): Promise<void> {
  const value: RoadmapProgress = {
    percent: Math.max(0, Math.min(100, Math.round(percent))),
    step,
    at: Date.now(),
  };
  try {
    await getRedis().set(key(assetId), JSON.stringify(value), 'EX', TTL_SECONDS);
  } catch (error: unknown) {
    logger.warn('roadmap.progress_write_failed', {
      assetId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export async function readProgress(assetId: string): Promise<RoadmapProgress | null> {
  try {
    const raw = await getRedis().get(key(assetId));
    return raw ? (JSON.parse(raw) as RoadmapProgress) : null;
  } catch {
    return null;
  }
}

/**
 * Reads many at once, for the faculty table.
 *
 * One round trip rather than one per row: a subject with seven chapters would
 * otherwise make seven calls to render a page that is mostly static.
 */
export async function readProgressMany(
  assetIds: readonly string[],
): Promise<Map<string, RoadmapProgress>> {
  const found = new Map<string, RoadmapProgress>();
  if (assetIds.length === 0) return found;

  try {
    const values = await getRedis().mget(assetIds.map(key));
    for (const [index, raw] of values.entries()) {
      if (!raw) continue;
      const id = assetIds[index];
      if (id) found.set(id, JSON.parse(raw) as RoadmapProgress);
    }
  } catch {
    // The table renders without the bars.
  }
  return found;
}

export async function clearProgress(assetId: string): Promise<void> {
  try {
    await getRedis().del(key(assetId));
  } catch {
    // It expires on its own.
  }
}
