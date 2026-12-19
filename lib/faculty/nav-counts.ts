import {LiveState} from '@prisma/client';
import {prisma} from '@/lib/prisma';
import {questionQueue} from '@/lib/checking/by-question';

/**
 * The numbers on the faculty sidebar (spec §12.3): live exams running, Q7/Q8
 * answers waiting for a mark, integrity flags not yet reviewed.
 *
 * They are college-wide (every teacher manages every student, spec §1), so
 * one cached answer serves every teacher. The layout asks on every page
 * change; the checking count reads every manual answer, so it is held for
 * 30 seconds — a badge a few seconds behind is fine, the pages themselves
 * are always exact.
 *
 * "Waiting for a mark" is the checking page's own rule (`needsMark`, D-58):
 * the badge, the dashboard and the queue must never disagree.
 */
export interface FacultyNavCounts {
  /** Exams whose paper is being written now (LIVE or PAUSED). */
  live: number;
  /** Exams with the lobby open and not started. */
  lobby: number;
  pendingChecks: number;
  unreviewedFlags: number;
}

const TTL_MS = 30_000;
let cached: {at: number; value: Promise<FacultyNavCounts>} | null = null;

async function read(): Promise<FacultyNavCounts> {
  const [states, queue, unreviewedFlags] = await Promise.all([
    prisma.liveExam.groupBy({
      by: ['state'],
      where: {state: {in: [LiveState.LIVE, LiveState.PAUSED, LiveState.LOBBY]}},
      _count: {_all: true},
    }),
    questionQueue(),
    prisma.integrityEvent.count({where: {reviewed: false, countsAsWarning: true}}),
  ]);
  const count = (state: LiveState) =>
    states.find((row) => row.state === state)?._count._all ?? 0;
  return {
    live: count(LiveState.LIVE) + count(LiveState.PAUSED),
    lobby: count(LiveState.LOBBY),
    pendingChecks: queue.reduce((sum, row) => sum + row.pending, 0),
    unreviewedFlags,
  };
}

export function facultyNavCounts(): Promise<FacultyNavCounts> {
  const now = Date.now();
  if (!cached || now - cached.at > TTL_MS) {
    const value = read();
    cached = {at: now, value};
    // A failed read is not kept: the next page asks again.
    value.catch(() => {
      if (cached?.value === value) cached = null;
    });
  }
  return cached.value;
}

/** Called after a mark or a review is saved, so the badge follows at once. */
export function forgetFacultyNavCounts(): void {
  cached = null;
}
