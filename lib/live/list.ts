/**
 * The live-exam list's rules (spec §12.3), pure so they can be tested and
 * shared by the list, the edit page and the server actions.
 *
 * Three questions a teacher asks of the list, in this order: what is running
 * now, what is coming, and what has finished. And one the old list could not
 * answer — "is anything stuck?" An exam scheduled for 17 December that still
 * says "Scheduled" on the 19th, or a lobby opened on the 11th that still says
 * "Lobby open" a week later, looked exactly like a healthy one.
 */

export type LiveStateName = 'DRAFT' | 'SCHEDULED' | 'LOBBY' | 'LIVE' | 'PAUSED' | 'ENDED';

export type LiveGroup = 'now' | 'upcoming' | 'ended';

/** Lobby open or paper being written: needs a teacher now. */
export function groupOf(state: LiveStateName): LiveGroup {
  if (state === 'LOBBY' || state === 'LIVE' || state === 'PAUSED') return 'now';
  if (state === 'ENDED') return 'ended';
  return 'upcoming';
}

/**
 * Splits the list into its three groups, each in the order a teacher wants:
 * what is running and what is next soonest first, what ended most recently
 * first.
 */
export function groupLiveExams<T extends {state: LiveStateName; scheduledAt: Date}>(
  rows: readonly T[],
): Record<LiveGroup, T[]> {
  const out: Record<LiveGroup, T[]> = {now: [], upcoming: [], ended: []};
  for (const row of rows) out[groupOf(row.state)].push(row);

  const soonest = (a: T, b: T) => a.scheduledAt.getTime() - b.scheduledAt.getTime();
  out.now.sort(soonest);
  out.upcoming.sort(soonest);
  out.ended.sort((a, b) => -soonest(a, b));
  return out;
}

/** How long after its scheduled time a lobby nobody started counts as stale. */
export const LOBBY_STALE_MS = 2 * 60 * 60 * 1000;

/** A lobby nobody has been seen in for this long is empty, so it may be edited. */
export const LOBBY_EMPTY_MS = 10 * 60 * 1000;

/** How long past the deadline a running exam nobody ended counts as overdue. */
export const DEADLINE_GRACE_MS = 5 * 60 * 1000;

export type LiveAlert =
  /** Scheduled (or draft) and its time has gone by: start it or reschedule. */
  | {kind: 'scheduledPassed'; since: Date}
  /** The lobby has been open for hours and nobody started it. */
  | {kind: 'lobbyStale'; since: Date}
  /** The time ran out and nobody pressed End. */
  | {kind: 'deadlinePassed'; since: Date};

export interface AlertInput {
  state: LiveStateName;
  scheduledAt: Date;
  deadlineAt: Date | null;
  /** When the first student came into the lobby (which is what opens it). */
  lobbySince: Date | null;
}

/** What, if anything, is wrong with this exam's state right now. */
export function liveAlert(row: AlertInput, now: Date): LiveAlert | null {
  const at = now.getTime();

  if ((row.state === 'SCHEDULED' || row.state === 'DRAFT') && row.scheduledAt.getTime() < at) {
    return {kind: 'scheduledPassed', since: row.scheduledAt};
  }

  if (row.state === 'LOBBY') {
    const since = row.lobbySince ?? row.scheduledAt;
    const started = Math.min(since.getTime(), row.scheduledAt.getTime());
    if (at - started > LOBBY_STALE_MS) return {kind: 'lobbyStale', since};
  }

  if (
    (row.state === 'LIVE' || row.state === 'PAUSED') &&
    row.deadlineAt &&
    at - row.deadlineAt.getTime() > DEADLINE_GRACE_MS
  ) {
    return {kind: 'deadlinePassed', since: row.deadlineAt};
  }

  return null;
}

export type EditRefusal = 'running' | 'ended' | 'lobby-busy';

/**
 * May this exam still be changed — edited, rescheduled or deleted?
 *
 * Before it has started, yes. A lobby, only when nobody has been seen in it
 * for ten minutes: changing the time or the batches under a hall of students
 * waiting at the door would strand them, but a lobby somebody opened last
 * week and walked away from is exactly the exam that needs rescheduling.
 * Once it has started or ended, never — those papers are somebody's result.
 * Duplicating is always allowed; it changes nothing.
 */
export function editRefusal(
  state: LiveStateName,
  lastSeenAt: Date | null,
  now: Date,
): EditRefusal | null {
  if (state === 'DRAFT' || state === 'SCHEDULED') return null;
  if (state === 'ENDED') return 'ended';
  if (state === 'LOBBY') {
    if (lastSeenAt && now.getTime() - lastSeenAt.getTime() < LOBBY_EMPTY_MS) return 'lobby-busy';
    return null;
  }
  return 'running';
}
