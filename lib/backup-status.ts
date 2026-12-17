import {prisma} from './prisma';

/**
 * Is there a recent, good backup? — Phase 2 §G3.4.
 *
 * The backup container (docker/backup/backup-now.sh) records every run in the
 * Setting table; this reads it back for the health check, the super admin's
 * banner, /sa/backups and Launch readiness (G6). The web process never runs
 * restic itself.
 *
 * "Good" means: the most recent run succeeded (including its off-site copy,
 * when one is configured), and the last success is under 26 hours old — a
 * nightly job that missed one night, plus two hours' grace.
 */

export const STALE_AFTER_HOURS = 26;

export interface BackupRun {
  at: string;
  ok: boolean;
  tag: string;
  snapshot: string;
  durationS: number;
  dbBytes: number;
  addedBytes: number;
  totalBytes: number;
  offsite: 'ok' | 'skipped' | 'failed';
  error: string;
}

export interface BackupCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface BackupVerify {
  at: string;
  ok: boolean;
  snapshot: string;
  from: string;
  durationS: number;
  checks: BackupCheck[];
}

export interface BackupSnapshot {
  id: string;
  time: string;
  tags: string[];
  files: number | null;
  bytes: number | null;
}

export type BackupState = 'ok' | 'stale' | 'failed' | 'never';

export interface BackupAssessment {
  state: BackupState;
  ok: boolean;
  /** Hours since the last successful backup, or null if there has never been one. */
  ageHours: number | null;
}

function time(value: string | null | undefined): number | null {
  if (!value) return null;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : at;
}

/** Pure, for the unit tests. */
export function assessBackup(
  input: {lastSuccessAt: string | null; lastRun: Pick<BackupRun, 'at' | 'ok'> | null},
  now: Date = new Date(),
): BackupAssessment {
  const success = time(input.lastSuccessAt);
  const run = time(input.lastRun?.at);
  const ageHours = success === null ? null : Math.max(0, (now.getTime() - success) / 3_600_000);

  if (success === null && run === null) return {state: 'never', ok: false, ageHours: null};
  // The latest attempt failed: say so even if an older success is recent.
  if (input.lastRun && !input.lastRun.ok && run !== null && (success === null || run >= success)) {
    return {state: 'failed', ok: false, ageHours};
  }
  if (ageHours === null || ageHours > STALE_AFTER_HOURS) return {state: 'stale', ok: false, ageHours};
  return {state: 'ok', ok: true, ageHours};
}

export interface BackupStatus extends BackupAssessment {
  lastSuccessAt: string | null;
  lastRun: BackupRun | null;
  lastVerify: BackupVerify | null;
  snapshots: BackupSnapshot[];
}

function asObject<T>(value: unknown): T | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as T) : null;
}

export async function readBackupStatus(now: Date = new Date()): Promise<BackupStatus> {
  let rows: {key: string; value: unknown}[] = [];
  try {
    rows = await prisma.setting.findMany({
      where: {key: {in: ['backup.lastAt', 'backup.lastRun', 'backup.lastVerify', 'backup.snapshots']}},
    });
  } catch {
    // Database unreachable: report "never", which is red, which is right.
  }
  const byKey = new Map(rows.map((row) => [row.key, row.value]));

  const lastAt = byKey.get('backup.lastAt');
  const lastSuccessAt = typeof lastAt === 'string' ? lastAt : null;
  const lastRun = asObject<BackupRun>(byKey.get('backup.lastRun'));
  const lastVerify = asObject<BackupVerify>(byKey.get('backup.lastVerify'));
  const list = byKey.get('backup.snapshots');
  const snapshots = Array.isArray(list) ? (list as BackupSnapshot[]) : [];

  return {
    ...assessBackup({lastSuccessAt, lastRun}, now),
    lastSuccessAt,
    lastRun,
    lastVerify,
    snapshots,
  };
}
