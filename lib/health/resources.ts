import {prisma} from '../prisma';
import {storedBytes} from '../s3';
import {logger} from '../logger';
import {
  type DiskUsage,
  type Level,
  type MemoryUsage,
  diskUsage,
  memoryUsage,
  worse,
} from './checks';

/**
 * The resource watch (Phase 2 §G4.3, DECISIONS.md D-135).
 *
 * Every 15 minutes the worker measures the disk, the memory, the size of the
 * database and of the stored files, and writes the result into the Setting
 * table. The System page reads it from there; the backup container reads its
 * time stamp and pings healthchecks.io for the worker, which has no route to
 * the internet itself (G2).
 *
 * Measured in the worker, not on each page load: listing every stored file
 * to add up its size takes seconds once there are tens of thousands of them.
 */

export const RESOURCES_KEY = 'system.resources';
export const WATCH_EVERY_MS = 15 * 60 * 1000;
/**
 * Older than this and the System page says the watch has stopped — which, as
 * the watch runs in the worker, usually means the worker has.
 */
export const RESOURCES_STALE_AFTER_MS = 35 * 60 * 1000;

export interface ResourceSnapshot {
  at: string;
  level: Level;
  disk: DiskUsage | null;
  memory: MemoryUsage;
  databaseBytes: number | null;
  storageBytes: number | null;
  durationMs: number;
}

async function databaseBytes(): Promise<number | null> {
  try {
    const rows = await prisma.$queryRaw<{bytes: bigint}[]>`
      SELECT pg_database_size(current_database())::bigint AS bytes`;
    return rows[0] ? Number(rows[0].bytes) : null;
  } catch {
    return null;
  }
}

export async function collectResources(): Promise<ResourceSnapshot> {
  const started = Date.now();
  const [disk, database, storage] = await Promise.all([
    diskUsage(),
    databaseBytes(),
    storedBytes().catch(() => null),
  ]);
  const memory = memoryUsage();
  const level = worse(disk?.level ?? 'ok', memory.level);

  return {
    at: new Date().toISOString(),
    level,
    disk,
    memory,
    databaseBytes: database,
    // storedBytes answers 0 when storage cannot be listed; 0 bytes on a
    // working system is impossible (the roadmaps alone are files).
    storageBytes: storage || null,
    durationMs: Date.now() - started,
  };
}

/** Measure, write it down, and say so in the log when it is bad. */
export async function runResourceWatch(): Promise<ResourceSnapshot> {
  const snapshot = await collectResources();

  await prisma.setting.upsert({
    where: {key: RESOURCES_KEY},
    create: {key: RESOURCES_KEY, value: snapshot as unknown as object},
    update: {value: snapshot as unknown as object},
  });

  const fields = {
    diskUsedPercent: snapshot.disk?.usedPercent ?? null,
    memoryUsedPercent: snapshot.memory.usedPercent,
    databaseBytes: snapshot.databaseBytes,
    storageBytes: snapshot.storageBytes,
  };
  if (snapshot.level === 'critical') logger.error('resources.critical', fields);
  else if (snapshot.level === 'warn') logger.warn('resources.warn', fields);
  else logger.info('resources.ok', fields);

  return snapshot;
}

export async function readResources(): Promise<ResourceSnapshot | null> {
  try {
    const row = await prisma.setting.findUnique({where: {key: RESOURCES_KEY}});
    const value = row?.value as Partial<ResourceSnapshot> | null | undefined;
    if (!value || typeof value.at !== 'string' || !value.memory) return null;
    return value as ResourceSnapshot;
  } catch {
    return null;
  }
}

export function resourcesStale(snapshot: ResourceSnapshot | null, now = Date.now()): boolean {
  if (!snapshot) return true;
  const at = new Date(snapshot.at).getTime();
  return Number.isNaN(at) || now - at > RESOURCES_STALE_AFTER_MS;
}
