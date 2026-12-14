import {logger} from './logger';
import {prisma} from './prisma';
import {getSetting} from './settings';

/**
 * Pruning old raw records (v2 §7), run once a day by the worker.
 *
 * - Anti-cheating events older than `retention.integrityMonths` (12). Before
 *   an attempt's old events go, their count and warning count are added to
 *   `Attempt.prunedEvents` / `prunedWarnings`, so a flag count shown later
 *   still says what happened in that paper.
 * - Audit rows older than `retention.auditMonths` (24).
 *
 * Both by age, over the `at` indexes, in batches so one run never holds a
 * long lock.
 */

const BATCH = 5_000;

export function monthsAgo(months: number, now = new Date()): Date {
  const cut = new Date(now);
  cut.setUTCMonth(cut.getUTCMonth() - months);
  return cut;
}

export async function pruneIntegrityEvents(now = new Date()): Promise<number> {
  const months = await getSetting('retention.integrityMonths');
  const cutoff = monthsAgo(months, now);
  let total = 0;

  for (;;) {
    const deleted = await prisma.$transaction(async (tx) => {
      const rows = await tx.integrityEvent.findMany({
        where: {at: {lt: cutoff}},
        select: {id: true, attemptId: true, countsAsWarning: true},
        take: BATCH,
      });
      if (rows.length === 0) return 0;

      const byAttempt = new Map<string, {events: number; warnings: number}>();
      for (const row of rows) {
        const entry = byAttempt.get(row.attemptId) ?? {events: 0, warnings: 0};
        entry.events += 1;
        if (row.countsAsWarning) entry.warnings += 1;
        byAttempt.set(row.attemptId, entry);
      }
      for (const [attemptId, counts] of byAttempt) {
        await tx.attempt.update({
          where: {id: attemptId},
          data: {
            prunedEvents: {increment: counts.events},
            prunedWarnings: {increment: counts.warnings},
          },
        });
      }
      await tx.integrityEvent.deleteMany({where: {id: {in: rows.map((row) => row.id)}}});
      return rows.length;
    });
    total += deleted;
    if (deleted < BATCH) break;
  }

  if (total > 0) logger.info('retention.integrity_pruned', {count: total, before: cutoff.toISOString()});
  return total;
}

export async function pruneAuditLog(now = new Date()): Promise<number> {
  const months = await getSetting('retention.auditMonths');
  const cutoff = monthsAgo(months, now);
  let total = 0;
  for (;;) {
    const deleted = await prisma.$executeRaw`
      DELETE FROM "AuditLog" WHERE id IN (
        SELECT id FROM "AuditLog" WHERE at < ${cutoff} LIMIT ${BATCH}
      )`;
    total += deleted;
    if (deleted < BATCH) break;
  }
  if (total > 0) logger.info('retention.audit_pruned', {count: total, before: cutoff.toISOString()});
  return total;
}

export async function runRetention(now = new Date()): Promise<{events: number; audit: number}> {
  const [events, audit] = [await pruneIntegrityEvents(now), await pruneAuditLog(now)];
  return {events, audit};
}
