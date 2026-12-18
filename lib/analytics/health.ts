import {LiveState} from '@prisma/client';
import {prisma, pingDatabase} from '../prisma';
import {getRedis, pingRedis} from '../redis';
import {storedBytes} from '../s3';
import {countActive} from '../health/active';
import {readResources} from '../health/resources';
import {readWorkerStatus, type WorkerStatus} from '../worker-health';
import {getEnv} from '../env';
import {logger} from '../logger';

/**
 * System health (spec §12.4 `/sa`, design/AdminDashboard.dc.html).
 *
 * The four tiles a super admin looks at before a live exam — who is online,
 * what is running, how much room is left, when the last backup was — plus
 * the two processes that must be up for an exam to work.
 *
 * Every check answers "down" rather than throwing. This page is what somebody
 * opens WHEN something is wrong, so it must render while half the stack is
 * unreachable.
 */

export interface ServiceStatus {
  key: string;
  up: boolean;
  detail: string | null;
}

export interface SystemHealth {
  onlineNow: number;
  liveExamsRunning: number;
  storageBytes: number | null;
  lastBackupAt: Date | null;
  services: ServiceStatus[];
  worker: WorkerStatus;
  realtimeUrl: string;
  counts: {students: number; faculty: number; questions: number; attempts: number};
}

/** A session seen in the last quarter hour counts as online. */
const ONLINE_WINDOW_MS = 15 * 60 * 1000;

export async function systemHealth(): Promise<SystemHealth> {
  const env = getEnv();

  const [database, redis, worker, realtime] = await Promise.all([
    pingDatabase(),
    pingRedis(),
    readWorkerStatus(),
    pingRealtime(),
  ]);

  // Everything below needs the database. With it down the page still renders,
  // with the counts blank and the first tile red — which is the one thing
  // somebody opening this page at 9am needs to see.
  if (!database) {
    return {
      onlineNow: 0,
      liveExamsRunning: 0,
      storageBytes: null,
      lastBackupAt: null,
      services: [
        {key: 'database', up: false, detail: null},
        {key: 'redis', up: redis, detail: null},
        {key: 'worker', up: worker.alive, detail: null},
        {key: 'realtime', up: realtime, detail: null},
      ],
      worker,
      realtimeUrl: env.REALTIME_URL,
      counts: {students: 0, faculty: 0, questions: 0, attempts: 0},
    };
  }

  const since = new Date(Date.now() - ONLINE_WINDOW_MS);

  // Active now (G4.3), from Redis; the old count of recent sign-ins when
  // Redis cannot say. Stored bytes from the worker's 15-minute watch: listing
  // every file on each page load took seconds once there were thousands.
  const [active, resources] = await Promise.all([countActive(), readResources()]);

  const [online, running, storage, backup, students, faculty, questions, attempts] =
    await Promise.all([
      active ??
        prisma.session.count({where: {expiresAt: {gt: new Date()}, createdAt: {gte: since}}}),
      prisma.liveExam.count({
        where: {state: {in: [LiveState.LIVE, LiveState.PAUSED, LiveState.LOBBY]}},
      }),
      resources?.storageBytes ?? storedBytes(),
      prisma.setting.findUnique({where: {key: 'backup.lastAt'}}),
      prisma.studentProfile.count(),
      prisma.facultyProfile.count(),
      prisma.question.count({where: {status: 'PUBLISHED'}}),
      prisma.attempt.count({where: {isPreview: false}}),
    ]);

  const lastBackupAt = backup && typeof backup.value === 'string' ? new Date(backup.value) : null;

  return {
    onlineNow: online,
    liveExamsRunning: running,
    storageBytes: storage,
    lastBackupAt: lastBackupAt && !Number.isNaN(lastBackupAt.getTime()) ? lastBackupAt : null,
    services: [
      {key: 'database', up: true, detail: null},
      {key: 'redis', up: redis, detail: null},
      {
        key: 'worker',
        up: worker.alive,
        detail: worker.lastSeenAt,
      },
      {key: 'realtime', up: realtime, detail: env.REALTIME_URL},
    ],
    worker,
    realtimeUrl: env.REALTIME_URL,
    counts: {students, faculty, questions, attempts},
  };
}

/**
 * Is the Socket.IO server answering?
 *
 * Checked over its own HTTP health route rather than by opening a socket: a
 * websocket handshake from the server process proves less than it costs, and
 * the realtime server answers `/rt/health` precisely so this can be cheap.
 */
export async function pingRealtime(): Promise<boolean> {
  return pingHealthUrl(realtimeHealthUrl());
}

/** The roadmap server's health, over the internal network in production. */
export async function pingRoadmaps(): Promise<boolean> {
  return pingHealthUrl(roadmapHealthUrl());
}

export function realtimeHealthUrl(): string {
  const env = getEnv();
  if (env.REALTIME_INTERNAL_URL) return `${env.REALTIME_INTERNAL_URL.replace(/\/$/, '')}/health`;
  const http = env.REALTIME_URL.replace(/^ws/, 'http').replace(/\/rt\/?$/, '');
  return `${http}/rt/health`;
}

export function roadmapHealthUrl(): string {
  const env = getEnv();
  return `${(env.ROADMAP_INTERNAL_URL || env.ROADMAP_ORIGIN).replace(/\/$/, '')}/health`;
}

async function pingHealthUrl(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(2000),
      cache: 'no-store',
    });
    return response.ok;
  } catch (error: unknown) {
    logger.debug('health.unreachable', {
      url,
      error: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
}

/** Records that a backup finished, so `/sa` can say when (spec §19). */
export async function recordBackup(at: Date = new Date()): Promise<void> {
  await prisma.setting.upsert({
    where: {key: 'backup.lastAt'},
    create: {key: 'backup.lastAt', value: at.toISOString()},
    update: {value: at.toISOString()},
  });
  await getRedis()
    .del('settings:backup.lastAt')
    .catch(() => undefined);
}
