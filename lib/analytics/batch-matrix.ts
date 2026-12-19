/**
 * The chapter × student heat-map of Batch analytics (spec §14.3).
 *
 * One row per student, one column per chapter of the batch's course, and a
 * cell for how that student does in that chapter. Pure, so the arithmetic
 * has one definition and its own tests; the page and the export both read
 * what this returns.
 *
 * A cell is computed exactly as the student's own profile computes chapter
 * accuracy (lib/analytics/student.ts): the `ConceptStat` roll-ups of every
 * concept in the chapter pooled — correct answers over answers — so the
 * cell a teacher reads here is the number the profile shows for that
 * student. Pooling weights each concept by how often it was answered.
 *
 * "Not tried" is not 0%: a student who has never answered anything in a
 * chapter has no accuracy there, and the batch average leaves them out
 * rather than counting them as a zero.
 */

export interface MatrixChapter {
  id: string;
  code: string;
  number: number;
  name: string;
  /** Every concept in the chapter, across its topics. */
  conceptIds: readonly string[];
}

export interface MatrixStudent {
  userId: string;
  prn: string;
  fullName: string;
}

/** One `ConceptStat` row: a student's answers in one concept. */
export interface MatrixStat {
  userId: string;
  conceptId: string;
  attempts: number;
  correct: number;
}

/** A student's answers in a chapter (or the whole course), pooled. */
export interface CellAccuracy {
  /** 0–1, or null when nothing was answered. */
  accuracy: number | null;
  correct: number;
  attempts: number;
}

/** A column's batch average: the mean of the students who tried it. */
export interface ColumnAverage {
  /** 0–1, or null when nobody in the batch has tried it. */
  accuracy: number | null;
  /** How many students the average is over. */
  tried: number;
}

export interface MatrixRow {
  userId: string;
  prn: string;
  fullName: string;
  /** One per chapter, in the order of `ChapterMatrix.chapters`. */
  cells: CellAccuracy[];
  /** Every chapter of the course pooled. */
  overall: CellAccuracy;
}

export interface ChapterMatrix {
  chapters: {code: string; number: number; name: string}[];
  rows: MatrixRow[];
  /** One per chapter: the column total row. */
  averages: ColumnAverage[];
  overallAverage: ColumnAverage;
  /** False while nobody in the batch has answered anything in the course. */
  anyTried: boolean;
}

export function buildChapterMatrix(input: {
  chapters: readonly MatrixChapter[];
  students: readonly MatrixStudent[];
  stats: readonly MatrixStat[];
}): ChapterMatrix {
  const chapters = [...input.chapters].sort((a, b) => a.number - b.number);

  // Which column each concept counts towards. A concept outside the course
  // (a student moved from another stream) counts nowhere.
  const columnOf = new Map<string, number>();
  chapters.forEach((chapter, index) => {
    for (const conceptId of chapter.conceptIds) columnOf.set(conceptId, index);
  });

  const totals = new Map<string, {correct: number[]; attempts: number[]}>();
  for (const stat of input.stats) {
    const column = columnOf.get(stat.conceptId);
    // The profile skips a roll-up with no answers in it; so does this.
    if (column === undefined || stat.attempts <= 0) continue;
    let entry = totals.get(stat.userId);
    if (!entry) {
      entry = {
        correct: new Array<number>(chapters.length).fill(0),
        attempts: new Array<number>(chapters.length).fill(0),
      };
      totals.set(stat.userId, entry);
    }
    entry.correct[column] = (entry.correct[column] ?? 0) + stat.correct;
    entry.attempts[column] = (entry.attempts[column] ?? 0) + stat.attempts;
  }

  const rows: MatrixRow[] = input.students.map((student) => {
    const entry = totals.get(student.userId);
    const cells = chapters.map((_, index) =>
      pooled(entry?.correct[index] ?? 0, entry?.attempts[index] ?? 0),
    );
    const overall = pooled(
      cells.reduce((sum, cell) => sum + cell.correct, 0),
      cells.reduce((sum, cell) => sum + cell.attempts, 0),
    );
    return {
      userId: student.userId,
      prn: student.prn,
      fullName: student.fullName,
      cells,
      overall,
    };
  });

  return {
    chapters: chapters.map(({code, number, name}) => ({code, number, name})),
    rows,
    averages: chapters.map((_, index) => average(rows.map((row) => row.cells[index]!.accuracy))),
    overallAverage: average(rows.map((row) => row.overall.accuracy)),
    anyTried: rows.some((row) => row.overall.attempts > 0),
  };
}

function pooled(correct: number, attempts: number): CellAccuracy {
  return {
    accuracy: attempts > 0 ? clamp01(correct / attempts) : null,
    correct,
    attempts,
  };
}

/**
 * The batch average of a column: each student who tried it counts once,
 * however much they practised, so one keen student does not stand in for
 * the class.
 */
function average(values: readonly (number | null)[]): ColumnAverage {
  const tried = values.filter((value): value is number => value !== null);
  return {
    accuracy: tried.length > 0 ? tried.reduce((sum, value) => sum + value, 0) / tried.length : null,
    tried: tried.length,
  };
}

// --- Sorting ---------------------------------------------------------------

export type MatrixSortKey = 'name' | 'overall';
export type SortDirection = 'ascending' | 'descending';

/**
 * Rows by name or by overall accuracy. A student who has tried nothing has
 * no place on an accuracy scale, so they go last in either direction rather
 * than first among the weakest.
 */
export function sortMatrixRows<T extends Pick<MatrixRow, 'fullName' | 'prn' | 'overall'>>(
  rows: readonly T[],
  key: MatrixSortKey,
  direction: SortDirection,
): T[] {
  const sign = direction === 'ascending' ? 1 : -1;
  const byName = (a: T, b: T) =>
    a.fullName.localeCompare(b.fullName, undefined, {sensitivity: 'base'}) ||
    a.prn.localeCompare(b.prn);

  return [...rows].sort((a, b) => {
    if (key === 'name') return sign * byName(a, b);
    const left = a.overall.accuracy;
    const right = b.overall.accuracy;
    if (left === null || right === null) {
      if (left === right) return byName(a, b);
      return left === null ? 1 : -1;
    }
    return sign * (left - right) || byName(a, b);
  });
}

// --- The scale ---------------------------------------------------------------

/**
 * Batch analytics is neutral (D-131): the heat-map is one accent colour at
 * five strengths, not red/amber/green. A step is a fifth of the scale, read
 * from the rounded percentage so a cell labelled 80% is never drawn as 79%.
 */
export type HeatStep = 'none' | 0 | 1 | 2 | 3 | 4;

export const HEAT_STEPS: readonly Exclude<HeatStep, 'none'>[] = [0, 1, 2, 3, 4];

export function heatStep(accuracy: number | null): HeatStep {
  if (accuracy === null) return 'none';
  return Math.min(4, Math.floor(percentOf(accuracy) / 20)) as Exclude<HeatStep, 'none'>;
}

/** 0–100, rounded: what every cell, tooltip and export prints. */
export function percentOf(accuracy: number): number {
  return Math.round(clamp01(accuracy) * 100);
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
