import type {StatusTone} from '../ui/status-tone';

/**
 * The student roll's filters, sorting and paging (spec §12.3, D-27).
 *
 * The roll is loaded once and worked on in the browser, so this is plain
 * functions over plain rows — no Prisma, no React — shared by the screen and
 * its unit tests. A selection is a set of ids kept apart from all of this:
 * it survives a filter, a sort and a page change (D-27).
 */

/** What the status pill says, worst first: a block beats a lock beats the rest. */
export type RollStatus = 'blocked' | 'locked' | 'new' | 'inactive' | 'active';

/** The order the Status filter lists them in. */
export const ROLL_STATUSES: readonly RollStatus[] = [
  'active',
  'inactive',
  'new',
  'locked',
  'blocked',
];

/**
 * One colour per status (lib/ui/status-tone.ts, spec §5.4): green active,
 * yellow gone quiet, blue new, red blocked. A lock from wrong passwords is
 * temporary and a teacher clears it in one click, so it is orange rather
 * than the red of a block.
 */
export const STUDENT_STATUS_TONE = {
  active: 'green',
  inactive: 'yellow',
  new: 'blue',
  locked: 'orange',
  blocked: 'red',
} as const satisfies Record<RollStatus, StatusTone>;

/** A student who has not signed in for longer than this reads as inactive. */
export const INACTIVE_AFTER_DAYS = 7;

export interface RollStudent {
  userId: string;
  prn: string;
  fullName: string;
  division: string;
  batchIds: string[];
  /** ISO timestamp, or null for a student who has never signed in. */
  lastLoginAt: string | null;
  status: 'ACTIVE' | 'BLOCKED';
  isLocked: boolean;
}

export function daysSince(iso: string, now: number = Date.now()): number {
  return Math.floor((now - Date.parse(iso)) / 86_400_000);
}

export function rollStatus(student: RollStudent, now: number = Date.now()): RollStatus {
  if (student.status === 'BLOCKED') return 'blocked';
  if (student.isLocked) return 'locked';
  if (!student.lastLoginAt) return 'new';
  return daysSince(student.lastLoginAt, now) > INACTIVE_AFTER_DAYS ? 'inactive' : 'active';
}

export interface RollFilters {
  search: string;
  division: string | null;
  batchId: string | null;
  status: RollStatus | null;
}

export const NO_FILTERS: RollFilters = {search: '', division: null, batchId: null, status: null};

export function hasFilters(filters: RollFilters): boolean {
  return (
    filters.search.trim() !== '' ||
    filters.division !== null ||
    filters.batchId !== null ||
    filters.status !== null
  );
}

export function filterRoll<T extends RollStudent>(
  students: readonly T[],
  filters: RollFilters,
  now: number = Date.now(),
): T[] {
  const term = filters.search.trim().toLowerCase();
  return students.filter((student) => {
    if (term && !`${student.prn} ${student.fullName}`.toLowerCase().includes(term)) return false;
    if (filters.division && student.division !== filters.division) return false;
    if (filters.batchId && !student.batchIds.includes(filters.batchId)) return false;
    if (filters.status && rollStatus(student, now) !== filters.status) return false;
    return true;
  });
}

export type RollSortKey = 'fullName' | 'prn' | 'lastLoginAt';

export interface RollSort {
  sortKey: RollSortKey;
  direction: 'ascending' | 'descending';
}

/**
 * Sorted by one column, or left in the server's class order (course,
 * division, roll number, name) when nothing is chosen. "Last active"
 * ascending puts the students who never signed in first: they are the least
 * active of all.
 */
export function sortRoll<T extends RollStudent>(
  students: readonly T[],
  sort: RollSort | null,
): T[] {
  if (!sort) return [...students];
  const sign = sort.direction === 'ascending' ? 1 : -1;
  const value = (student: T): string | number => {
    if (sort.sortKey === 'lastLoginAt') {
      return student.lastLoginAt ? Date.parse(student.lastLoginAt) : Number.NEGATIVE_INFINITY;
    }
    return student[sort.sortKey].toLocaleLowerCase();
  };
  return [...students].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    if (left === right) return a.fullName.localeCompare(b.fullName);
    if (typeof left === 'number' && typeof right === 'number') return (left - right) * sign;
    return String(left).localeCompare(String(right)) * sign;
  });
}

/** One page of rows; a page past the end shows the last one. */
export function pageOf<T>(
  rows: readonly T[],
  page: number,
  size: number,
): {rows: T[]; page: number; pages: number} {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  return {rows: rows.slice((current - 1) * size, current * size), page: current, pages};
}

/** How many selected students the filters are hiding — said beside the count. */
export function hiddenSelected(
  selected: ReadonlySet<string>,
  matching: readonly {userId: string}[],
): number {
  const shown = new Set(matching.map((student) => student.userId));
  let hidden = 0;
  for (const id of selected) if (!shown.has(id)) hidden += 1;
  return hidden;
}

/** A Status filter value from the URL, or none. */
export function asRollStatus(value: string | null | undefined): RollStatus | null {
  return ROLL_STATUSES.includes(value as RollStatus) ? (value as RollStatus) : null;
}
