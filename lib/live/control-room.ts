import type {AttendanceRow, AttendanceUpdate, IntegrityFeedItem} from './protocol';

/**
 * The control room's arithmetic (spec §12.3), pure and client-safe: the
 * clock in the header, and which of 300 rows a teacher sees in what order.
 * The numbers themselves are the server's (`attendance:update`); this only
 * decides how to show them.
 */

/** Under five minutes the clock turns red, as the students' own does. */
export const URGENT_SECONDS = 5 * 60;

export type ClockView =
  /** The paper is being written: seconds left, red near the end. */
  | {kind: 'timeLeft'; seconds: number; urgent: boolean}
  /** Paused: every clock in the hall is stopped. */
  | {kind: 'paused'}
  /** Lobby or scheduled, before the time. */
  | {kind: 'startsIn'; seconds: number}
  /** Lobby or scheduled, and the time has come: start when ready. */
  | {kind: 'scheduledPassed'}
  /** Over: nothing to count. */
  | null;

export function clockView(input: {
  state: AttendanceUpdate['state'];
  deadlineAt: string | null;
  scheduledAt: string;
  /** The server's now, in ms (the browser's, corrected by the offset). */
  now: number;
}): ClockView {
  const {state, now} = input;

  if (state === 'ENDED') return null;
  if (state === 'PAUSED') return {kind: 'paused'};

  if (state === 'LIVE') {
    if (!input.deadlineAt) return null;
    const seconds = Math.max(0, Math.floor((new Date(input.deadlineAt).getTime() - now) / 1000));
    return {kind: 'timeLeft', seconds, urgent: seconds < URGENT_SECONDS};
  }

  const seconds = Math.floor((new Date(input.scheduledAt).getTime() - now) / 1000);
  return seconds > 0 ? {kind: 'startsIn', seconds} : {kind: 'scheduledPassed'};
}

// ---------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------

export type RoomFilter = 'all' | 'present' | 'absent' | 'attention';
export type RoomSortKey = 'name' | 'status' | 'warnings' | 'progress';
export interface RoomSort {
  key: RoomSortKey;
  direction: 'ascending' | 'descending';
}

/**
 * Status order for sorting: the ones that need a teacher first. A dropped
 * connection and an auto-submitted paper are what a teacher walks over to;
 * a student who handed in, or never came, can wait.
 */
const STATUS_RANK: Record<AttendanceRow['status'], number> = {
  DISCONNECTED: 0,
  AUTO_SUBMITTED: 1,
  REMOVED: 2,
  WRITING: 3,
  IN_LOBBY: 4,
  SUBMITTED: 5,
  ABSENT: 6,
};

/** Somebody a teacher should look at now (the "Needs attention" filter). */
export function needsAttention(row: AttendanceRow): boolean {
  return row.warnings > 0 || row.status === 'DISCONNECTED' || row.status === 'AUTO_SUBMITTED';
}

function matches(row: AttendanceRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return row.name.toLowerCase().includes(needle) || row.prn.toLowerCase().includes(needle);
}

function progressOf(row: AttendanceRow): number {
  if (row.status === 'ABSENT') return -1;
  return row.total > 0 ? row.answered / row.total : 0;
}

/** The rows to draw: filtered, searched by name or PRN, sorted. */
export function visibleRows(
  rows: readonly AttendanceRow[],
  options: {filter: RoomFilter; query: string; sort: RoomSort | null},
): AttendanceRow[] {
  const shown = rows.filter((row) => {
    if (!matches(row, options.query)) return false;
    if (options.filter === 'present') return row.status !== 'ABSENT';
    if (options.filter === 'absent') return row.status === 'ABSENT';
    if (options.filter === 'attention') return needsAttention(row);
    return true;
  });

  const byName = (a: AttendanceRow, b: AttendanceRow) =>
    a.name.localeCompare(b.name, undefined, {sensitivity: 'base'}) || a.prn.localeCompare(b.prn);
  const sort = options.sort ?? {key: 'name', direction: 'ascending'};
  const sign = sort.direction === 'ascending' ? 1 : -1;

  const compare = (a: AttendanceRow, b: AttendanceRow): number => {
    switch (sort.key) {
      case 'status':
        return STATUS_RANK[a.status] - STATUS_RANK[b.status];
      case 'warnings':
        return a.warnings - b.warnings;
      case 'progress':
        return progressOf(a) - progressOf(b);
      default:
        return byName(a, b);
    }
  };

  return [...shown].sort((a, b) => sign * compare(a, b) || byName(a, b));
}

// ---------------------------------------------------------------------------
// The integrity feed
// ---------------------------------------------------------------------------

/** One stored event, as `numberFeed` needs it. */
export interface StoredEvent {
  attemptId: string;
  userId: string;
  name: string;
  prn: string;
  type: IntegrityFeedItem['type'];
  at: Date;
  countsAsWarning: boolean;
}

/**
 * Turns stored events into the feed, newest first, each carrying how many
 * warnings that student had reached at that moment — the "warning 2" a
 * teacher saw live, so a reload shows the same lines.
 */
export function numberFeed(events: readonly StoredEvent[], limit: number): IntegrityFeedItem[] {
  const ordered = [...events].sort((a, b) => a.at.getTime() - b.at.getTime());
  const count = new Map<string, number>();

  const items = ordered.map((event) => {
    const warnings = (count.get(event.attemptId) ?? 0) + (event.countsAsWarning ? 1 : 0);
    count.set(event.attemptId, warnings);
    return {
      userId: event.userId,
      name: event.name,
      prn: event.prn,
      type: event.type,
      at: event.at.toISOString(),
      countsAsWarning: event.countsAsWarning,
      warnings,
    };
  });

  return items.reverse().slice(0, limit);
}

/** Integrity events of one exam, by type, for the after-exam summary. */
export function countByType(
  events: readonly {type: string; countsAsWarning: boolean; prn: string}[],
): {byType: {type: string; count: number}[]; students: number; warnings: number} {
  const byType = new Map<string, number>();
  const students = new Set<string>();
  let warnings = 0;
  for (const event of events) {
    byType.set(event.type, (byType.get(event.type) ?? 0) + 1);
    students.add(event.prn);
    if (event.countsAsWarning) warnings += 1;
  }
  return {
    byType: [...byType.entries()]
      .map(([type, count]) => ({type, count}))
      .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type)),
    students: students.size,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// The question analysis, after the end
// ---------------------------------------------------------------------------

export type QuestionSortKey = 'label' | 'attempted' | 'percentCorrect';
export interface QuestionSort {
  key: QuestionSortKey;
  direction: 'ascending' | 'descending';
}

/**
 * The question analysis's rows in the order asked for (spec §14.3).
 *
 * Paper order by default. "% correct" ascending puts the questions the class
 * found hardest first, which is why a teacher sorts it. Q7 and Q8 have no
 * "correct" and stay at the bottom whichever way it is sorted — a dash at the
 * top of a "hardest first" list would read as the hardest question of all.
 */
export function sortQuestionRows<
  T extends {order: number; attempted: number; percentCorrect: number | null},
>(rows: readonly T[], sort: QuestionSort | null): T[] {
  const sign = sort?.direction === 'descending' ? -1 : 1;
  const byOrder = (a: T, b: T) => a.order - b.order;

  const compare = (a: T, b: T): number => {
    switch (sort?.key) {
      case 'attempted':
        return sign * (a.attempted - b.attempted);
      case 'percentCorrect':
        if (a.percentCorrect === null || b.percentCorrect === null) {
          return (a.percentCorrect === null ? 1 : 0) - (b.percentCorrect === null ? 1 : 0);
        }
        return sign * (a.percentCorrect - b.percentCorrect);
      case 'label':
        return sign * byOrder(a, b);
      default:
        return 0;
    }
  };

  return [...rows].sort((a, b) => compare(a, b) || byOrder(a, b));
}

/** The colour of a "% correct" bar: the thresholds the student's weak concepts use. */
export function correctTone(percent: number): 'error' | 'warning' | 'success' {
  if (percent < 40) return 'error';
  if (percent < 60) return 'warning';
  return 'success';
}
