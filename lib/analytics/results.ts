import {AttemptStatus, PaperKind} from '@prisma/client';
import {prisma} from '../prisma';

/**
 * A student's submitted papers, newest first, a page at a time — the Results
 * list on My progress, which is where Home's "All results" leads.
 *
 * Every timed paper they sat (mock tests, custom mocks, model papers, PYQs,
 * test series, live exams). Practice is not here: it is checked in the
 * browser and kept as session summaries, not papers (D-113). Teacher
 * previews never count.
 */

export const RESULTS_PAGE_SIZE = 10;

/** Practice kinds from before D-113, should any old attempt survive. */
const PRACTICE_KINDS: PaperKind[] = [
  PaperKind.CHAPTER,
  PaperKind.CONCEPT,
  PaperKind.QUICK,
  PaperKind.PRACTICE,
];

export interface StudentResult {
  id: string;
  at: Date;
  title: string;
  kind: PaperKind;
  /** What the row shows: Q1–Q6 so far while Q7/Q8 wait, else the total. */
  score: number;
  totalMarks: number;
  pending: boolean;
}

export async function studentResults(
  userId: string,
  requestedPage: string | undefined,
  pageSize: number = RESULTS_PAGE_SIZE,
): Promise<{rows: StudentResult[]; total: number; page: number}> {
  const where = {
    userId,
    status: AttemptStatus.SUBMITTED,
    isPreview: false,
    paper: {kind: {notIn: PRACTICE_KINDS}},
  };
  const total = await prisma.attempt.count({where});
  const page = pageFrom(requestedPage, total, pageSize);
  const rows = await prisma.attempt.findMany({
    where,
    orderBy: [{submittedAt: 'desc'}, {id: 'desc'}],
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      submittedAt: true,
      startedAt: true,
      scoreAuto: true,
      scoreTotal: true,
      manualPending: true,
      paper: {select: {title: true, kind: true, totalMarks: true}},
    },
  });

  return {
    total,
    page,
    rows: rows.map((row) =>
      toResult({
        id: row.id,
        at: row.submittedAt ?? row.startedAt,
        title: row.paper.title,
        kind: row.paper.kind,
        scoreAuto: row.scoreAuto,
        scoreTotal: row.scoreTotal,
        totalMarks: row.paper.totalMarks,
        manualPending: row.manualPending,
      }),
    ),
  };
}

/** One attempt as a results row. Pure. */
export function toResult(row: {
  id: string;
  at: Date;
  title: string;
  kind: PaperKind;
  scoreAuto: number | null;
  scoreTotal: number | null;
  totalMarks: number;
  manualPending: boolean;
}): StudentResult {
  return {
    id: row.id,
    at: row.at,
    title: row.title,
    kind: row.kind,
    score: (row.manualPending ? row.scoreAuto : row.scoreTotal) ?? 0,
    totalMarks: row.totalMarks,
    pending: row.manualPending,
  };
}

/**
 * The kind to print beside a result, or null when its title already says it:
 * a generated paper is titled "Mock test · Science" or "Custom mock · 2
 * chapters", so a "Mock test" label beside it only repeats the title.
 */
export function kindShown(kind: PaperKind): PaperKind | null {
  return kind === PaperKind.FULL_MOCK || kind === PaperKind.CUSTOM ? null : kind;
}

/** Page 1 for anything that is not a page number in range. */
export function pageFrom(raw: string | undefined, total: number, pageSize = RESULTS_PAGE_SIZE) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Number(raw);
  return Number.isInteger(page) && page >= 1 && page <= pages ? page : 1;
}

export function isPracticeKind(kind: PaperKind): boolean {
  return PRACTICE_KINDS.includes(kind);
}
