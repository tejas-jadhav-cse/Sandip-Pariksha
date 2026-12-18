import {LiveState} from '@prisma/client';
import {prisma, pingDatabase} from '../prisma';
import {pingRedis} from '../redis';
import {pingS3} from '../s3';
import {readWorkerStatus, type WorkerStatus} from '../worker-health';
import {readBackupStatus, type BackupStatus} from '../backup-status';
import {timed, diskUsage, type DiskUsage} from '../health/checks';
import {readResources, resourcesStale, type ResourceSnapshot} from '../health/resources';
import {countActive} from '../health/active';
import {appVersion} from '../version';
import {pingRealtime, pingRoadmaps} from './health';

/**
 * Everything on the super admin's System page (Phase 2 §G4.3, D-135):
 * service status, the last backup, disk/memory/database size, active users,
 * live exams in progress and the version.
 *
 * Like the overview, every part answers "unknown" rather than throwing: this
 * page is opened when something is wrong.
 */

export interface ServiceRow {
  key: 'web' | 'realtime' | 'roadmaps' | 'worker' | 'database' | 'redis' | 'storage';
  up: boolean;
  ms: number | null;
}

export interface SystemStatus {
  version: string;
  checkedAt: Date;
  services: ServiceRow[];
  worker: WorkerStatus;
  backup: BackupStatus;
  resources: ResourceSnapshot | null;
  resourcesStale: boolean;
  /** Measured now by the web process, so it is current even if the watch is not. */
  diskNow: DiskUsage | null;
  activeUsers: number | null;
  liveExams: {running: number; lobby: number};
}

export async function systemStatus(): Promise<SystemStatus> {
  const [database, redis, storage, realtime, roadmaps, worker, backup, resources, diskNow] =
    await Promise.all([
      timed(pingDatabase),
      timed(pingRedis),
      timed(pingS3),
      timed(pingRealtime),
      timed(pingRoadmaps),
      readWorkerStatus(),
      readBackupStatus(),
      readResources(),
      diskUsage(),
    ]);

  const [activeUsers, liveExams] = await Promise.all([
    countActive(),
    database.ok ? countLiveExams() : Promise.resolve({running: 0, lobby: 0}),
  ]);

  return {
    version: appVersion(),
    checkedAt: new Date(),
    services: [
      // This page rendering is the web app's check.
      {key: 'web', up: true, ms: null},
      {key: 'realtime', up: realtime.ok, ms: realtime.ms ?? null},
      {key: 'roadmaps', up: roadmaps.ok, ms: roadmaps.ms ?? null},
      {key: 'worker', up: worker.alive, ms: null},
      {key: 'database', up: database.ok, ms: database.ms ?? null},
      {key: 'redis', up: redis.ok, ms: redis.ms ?? null},
      {key: 'storage', up: storage.ok, ms: storage.ms ?? null},
    ],
    worker,
    backup,
    resources,
    resourcesStale: resourcesStale(resources),
    diskNow,
    activeUsers,
    liveExams,
  };
}

async function countLiveExams(): Promise<{running: number; lobby: number}> {
  try {
    const [running, lobby] = await Promise.all([
      prisma.liveExam.count({where: {state: {in: [LiveState.LIVE, LiveState.PAUSED]}}}),
      prisma.liveExam.count({where: {state: LiveState.LOBBY}}),
    ]);
    return {running, lobby};
  } catch {
    return {running: 0, lobby: 0};
  }
}
