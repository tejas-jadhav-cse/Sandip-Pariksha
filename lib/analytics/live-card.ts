import {kolkataDay} from './countdown';

/**
 * Which live exam the faculty dashboard's card shows, and as what.
 *
 * The card used to show the first open exam by schedule, whatever its date,
 * so a lobby left open on 11 December was still "Today's live exam" a week
 * later. It now shows what is actually happening, in this order:
 *
 *  1. `now` — a paper being written (LIVE or PAUSED);
 *  2. `today` — a lobby or a scheduled exam whose date is today in Kolkata
 *     (an open lobby before a merely scheduled one);
 *  3. `staleLobby` — a lobby opened on an earlier day and never started or
 *     ended, which needs a teacher to end or reschedule it;
 *  4. `next` — the next scheduled exam on a later day, with its date;
 *  5. `staleScheduled` — scheduled for an earlier day and never opened.
 *
 * Days are Kolkata days (the exam hall's clock), never the server's zone.
 * Pure, so it is unit-tested without a database.
 */
export type LiveCardKind = 'now' | 'today' | 'staleLobby' | 'next' | 'staleScheduled';

export interface LiveCandidate {
  state: string;
  scheduledAt: Date;
}

export function pickLiveCard<T extends LiveCandidate>(
  exams: readonly T[],
  now: Date = new Date(),
): {exam: T; kind: LiveCardKind} | null {
  const today = kolkataDay(now);
  const byTime = [...exams].sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
  const dayOf = (exam: T) => kolkataDay(exam.scheduledAt);

  const writing = byTime.find((exam) => exam.state === 'LIVE' || exam.state === 'PAUSED');
  if (writing) return {exam: writing, kind: 'now'};

  const todays = byTime.filter(
    (exam) => (exam.state === 'LOBBY' || exam.state === 'SCHEDULED') && dayOf(exam) === today,
  );
  const todayPick = todays.find((exam) => exam.state === 'LOBBY') ?? todays[0];
  if (todayPick) return {exam: todayPick, kind: 'today'};

  const staleLobby = byTime.find((exam) => exam.state === 'LOBBY' && dayOf(exam) < today);
  if (staleLobby) return {exam: staleLobby, kind: 'staleLobby'};

  const next = byTime.find((exam) => exam.state === 'SCHEDULED' && dayOf(exam) > today);
  if (next) return {exam: next, kind: 'next'};

  // The most recent of the ones nobody opened.
  const staleScheduled = [...byTime]
    .reverse()
    .find((exam) => exam.state === 'SCHEDULED' && dayOf(exam) < today);
  if (staleScheduled) return {exam: staleScheduled, kind: 'staleScheduled'};

  return null;
}
