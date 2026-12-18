import {statfs} from 'node:fs/promises';
import {freemem, totalmem} from 'node:os';
import {appVersion} from '../version';

/**
 * Health checks shared by every process (Phase 2 §G4.1, DECISIONS.md D-135).
 *
 * Each service's `/health` answers with the same shape: an overall `status`
 * and one entry per dependency it actually uses. The web app checks the
 * database, Redis, storage, the worker and the backups; the live-exam server
 * the database and Redis; the roadmap server storage only (it is given no
 * database or Redis credentials, G2). All three report free disk.
 *
 * Two rules decide the status:
 *
 * - a dependency the service cannot work without (database, Redis, storage)
 *   being unreachable, or the disk being 90 % full, is **down**;
 * - anything that hurts later rather than now — the worker, a stale backup,
 *   a disk at 75 % — is **warn**.
 *
 * The HTTP status stays 200 unless the caller asks with `?strict=1`. Docker's
 * own health checks call without it, so a database blip does not make Docker
 * restart the web process mid-exam (the answers are buffered in the browser);
 * an uptime monitor calls with it, so the same blip emails the owner.
 */

export type Level = 'ok' | 'warn' | 'critical';
export type Status = 'ok' | 'warn' | 'down';

/** Disk thresholds from the brief: warn at 75 %, critical at 90 %. */
export const DISK_WARN_PERCENT = 75;
export const DISK_CRITICAL_PERCENT = 90;
/**
 * Memory is measured as the host's *available* memory, which already counts
 * the page cache as free, so a high figure is real pressure.
 */
export const MEMORY_WARN_PERCENT = 85;
export const MEMORY_CRITICAL_PERCENT = 95;

export function levelFor(percent: number, warnAt: number, criticalAt: number): Level {
  if (percent >= criticalAt) return 'critical';
  if (percent >= warnAt) return 'warn';
  return 'ok';
}

/** The worse of two levels. */
export function worse(a: Level, b: Level): Level {
  const rank: Record<Level, number> = {ok: 0, warn: 1, critical: 2};
  return rank[a] >= rank[b] ? a : b;
}

export interface Check {
  ok: boolean;
  /**
   * `critical` checks make the service *down* when they fail; `warning` ones
   * only make it *warn*.
   */
  severity: 'critical' | 'warning';
  ms?: number;
  [detail: string]: unknown;
}

/**
 * Runs a probe with a time limit and reports how long it took.
 *
 * A probe that hangs is a failed probe: the health route must answer in a
 * couple of seconds even when Postgres has stopped answering.
 */
export async function timed(
  probe: () => Promise<boolean>,
  severity: Check['severity'] = 'critical',
  timeoutMs = 2500,
): Promise<Check> {
  const started = Date.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    const ok = await Promise.race([
      probe().catch(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
    return {ok, severity, ms: Date.now() - started};
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface DiskUsage {
  path: string;
  totalBytes: number;
  freeBytes: number;
  usedPercent: number;
  level: Level;
}

/**
 * Where to measure. Inside a container `/` is the overlay on the host's
 * Docker disk — the same disk the database, the files and the backups live
 * on — which is the number that matters. `WATCH_DISK_PATH` overrides it.
 */
export function diskPath(): string {
  const configured = process.env.WATCH_DISK_PATH?.trim();
  if (configured) return configured;
  return process.platform === 'win32' ? process.cwd() : '/';
}

/** `df`'s arithmetic: used / (used + available to ordinary users). */
export function diskFromStats(
  path: string,
  stats: {blocks: number; bfree: number; bavail: number; bsize: number},
): DiskUsage {
  const used = Math.max(0, stats.blocks - stats.bfree);
  const usable = used + stats.bavail;
  const usedPercent = usable > 0 ? Math.round((used / usable) * 1000) / 10 : 0;
  return {
    path,
    totalBytes: stats.blocks * stats.bsize,
    freeBytes: stats.bavail * stats.bsize,
    usedPercent,
    level: levelFor(usedPercent, DISK_WARN_PERCENT, DISK_CRITICAL_PERCENT),
  };
}

export async function diskUsage(path = diskPath()): Promise<DiskUsage | null> {
  try {
    const stats = await statfs(path);
    return diskFromStats(path, {
      blocks: Number(stats.blocks),
      bfree: Number(stats.bfree),
      bavail: Number(stats.bavail),
      bsize: Number(stats.bsize),
    });
  } catch {
    return null;
  }
}

export interface MemoryUsage {
  totalBytes: number;
  availableBytes: number;
  usedPercent: number;
  level: Level;
}

/**
 * The host's memory. A container sees the host's /proc/meminfo, and Node's
 * `freemem()` reads MemAvailable from it — which is what `free` calls
 * "available", the honest figure.
 */
export function memoryUsage(total = totalmem(), available = freemem()): MemoryUsage {
  const usedPercent = total > 0 ? Math.round(((total - available) / total) * 1000) / 10 : 0;
  return {
    totalBytes: total,
    availableBytes: available,
    usedPercent,
    level: levelFor(usedPercent, MEMORY_WARN_PERCENT, MEMORY_CRITICAL_PERCENT),
  };
}

/** The disk as a health check: critical at 90 %, a warning at 75 %. */
export function diskCheck(disk: DiskUsage | null): Check {
  if (!disk) return {ok: false, severity: 'warning', level: 'unknown', freePercent: null};
  return {
    ok: disk.level === 'ok',
    severity: disk.level === 'critical' ? 'critical' : 'warning',
    level: disk.level,
    freePercent: Math.round((100 - disk.usedPercent) * 10) / 10,
  };
}

export function overallStatus(checks: Record<string, Check>): Status {
  let status: Status = 'ok';
  for (const check of Object.values(checks)) {
    if (check.ok) continue;
    if (check.severity === 'critical') return 'down';
    status = 'warn';
  }
  return status;
}

export interface HealthBody {
  /** True while the process is serving at all — what Docker's check reads. */
  ok: true;
  status: Status;
  service: string;
  version: string;
  uptimeSeconds: number;
  checks: Record<string, Check>;
  at: string;
  [extra: string]: unknown;
}

export function healthBody(
  service: string,
  checks: Record<string, Check>,
  extra: Record<string, unknown> = {},
): HealthBody {
  return {
    ok: true,
    status: overallStatus(checks),
    service,
    version: appVersion(),
    uptimeSeconds: Math.round(process.uptime()),
    checks,
    ...extra,
    at: new Date().toISOString(),
  };
}

/** 503 only for a strict caller (an uptime monitor) when the service is down. */
export function healthHttpStatus(body: Pick<HealthBody, 'status'>, strict: boolean): number {
  return strict && body.status === 'down' ? 503 : 200;
}

/** `?strict=1` (or `true`) on a health URL. */
export function isStrict(url: string): boolean {
  const query = url.split('?')[1];
  if (!query) return false;
  const value = new URLSearchParams(query).get('strict');
  return value === '1' || value === 'true';
}
