import {AttemptStatus, PaperKind, PubStatus} from '@prisma/client';
import {isBuiltPaper} from '../papers/built';
import {prisma} from '../prisma';
import type {StudentContext} from './context';

/**
 * What the Tests area lists (v2 §3): faculty-built model and previous-year
 * papers in one list, and the test series the student's batches are in.
 *
 * The full mock is not here — it is generated from the blueprint when the
 * student presses Start (spec §8.1), so there is nothing to list in advance.
 */

export interface FixedPaperCard {
  id: string;
  kind: 'MODEL' | 'PYQ';
  title: string;
  /** Generated from the question bank, not a model paper somebody uploaded. */
  built: boolean;
  /** "2023", for a previous-year paper whose year is known. */
  pyqYear: string | null;
  durationMin: number | null;
  totalMarks: number;
  createdAt: Date;
  /** The latest submitted score, or null if never sat. */
  lastScore: number | null;
  lastPending: boolean;
  /** An attempt already open on it, to resume rather than restart. */
  inProgressId: string | null;
  /** The teacher uploaded the original paper as a PDF (D-126). */
  hasPdf: boolean;
}

export async function fixedPapers(context: StudentContext): Promise<FixedPaperCard[]> {
  const papers = await prisma.paper.findMany({
    where: {
      streamId: context.streamId,
      forUserId: null,
      status: PubStatus.PUBLISHED,
      kind: {in: [PaperKind.MODEL, PaperKind.PYQ]},
    },
    orderBy: {createdAt: 'desc'},
    select: {
      id: true,
      kind: true,
      title: true,
      durationMin: true,
      totalMarks: true,
      settings: true,
      createdAt: true,
      pdfKey: true,
    },
  });
  if (papers.length === 0) return [];

  const attempts = await latestAttempts(
    context.userId,
    papers.map((paper) => paper.id),
  );

  return papers.map((paper) => {
    const mine = attempts.get(paper.id);
    return {
      id: paper.id,
      kind: paper.kind as 'MODEL' | 'PYQ',
      title: paper.title,
      built: isBuiltPaper(paper.settings),
      pyqYear: pyqYearOf(paper.settings),
      durationMin: paper.durationMin,
      totalMarks: paper.totalMarks,
      createdAt: paper.createdAt,
      lastScore: mine?.submitted
        ? (mine.submitted.scoreTotal ?? mine.submitted.scoreAuto ?? 0)
        : null,
      lastPending: mine?.submitted?.manualPending ?? false,
      inProgressId: mine?.inProgressId ?? null,
      hasPdf: Boolean(paper.pdfKey),
    };
  });
}

/** The year a PYQ paper was set, kept in its settings by the paper import. */
export function pyqYearOf(settings: unknown): string | null {
  const raw = (settings ?? {}) as {pyqYear?: unknown};
  if (typeof raw.pyqYear !== 'string' || raw.pyqYear.trim() === '') return null;
  // "March 2023" shows as "2023": the badge is a year, not a sitting.
  const year = raw.pyqYear.match(/\b(19|20)\d{2}\b/);
  return year ? year[0] : raw.pyqYear.trim();
}

export type SeriesItemState = 'upcoming' | 'open' | 'closed' | 'done';

export interface SeriesItemCard {
  paperId: string;
  position: number;
  title: string;
  durationMin: number | null;
  totalMarks: number;
  opensAt: Date;
  closesAt: Date;
  state: SeriesItemState;
  lastScore: number | null;
  lastPending: boolean;
  inProgressId: string | null;
}

export interface SeriesCardView {
  id: string;
  name: string;
  items: SeriesItemCard[];
}

/** Every test series this student's batches are in, its papers in order. */
export async function seriesForStudent(
  context: StudentContext,
  now: Date = new Date(),
): Promise<SeriesCardView[]> {
  const batches = await prisma.batchStudent.findMany({
    where: {studentId: context.userId},
    select: {batchId: true},
  });
  if (batches.length === 0) return [];

  const series = await prisma.testSeries.findMany({
    where: {streamId: context.streamId, batchIds: {hasSome: batches.map((row) => row.batchId)}},
    orderBy: {name: 'asc'},
    select: {
      id: true,
      name: true,
      items: {
        orderBy: {position: 'asc'},
        select: {paperId: true, position: true, opensAt: true, closesAt: true},
      },
    },
  });
  const paperIds = series.flatMap((entry) => entry.items.map((item) => item.paperId));
  if (paperIds.length === 0) return [];

  const [papers, attempts] = await Promise.all([
    prisma.paper.findMany({
      where: {id: {in: paperIds}},
      select: {id: true, title: true, durationMin: true, totalMarks: true},
    }),
    latestAttempts(context.userId, paperIds),
  ]);
  const paperById = new Map(papers.map((paper) => [paper.id, paper]));

  return series.map((entry) => ({
    id: entry.id,
    name: entry.name,
    items: entry.items.flatMap((item) => {
      const paper = paperById.get(item.paperId);
      if (!paper) return [];
      const mine = attempts.get(item.paperId);
      return [
        {
          paperId: item.paperId,
          position: item.position,
          title: paper.title,
          durationMin: paper.durationMin,
          totalMarks: paper.totalMarks,
          opensAt: item.opensAt,
          closesAt: item.closesAt,
          state: seriesState(item, Boolean(mine?.submitted), now),
          lastScore: mine?.submitted
            ? (mine.submitted.scoreTotal ?? mine.submitted.scoreAuto ?? 0)
            : null,
          lastPending: mine?.submitted?.manualPending ?? false,
          inProgressId: mine?.inProgressId ?? null,
        },
      ];
    }),
  }));
}

/**
 * A series paper is sat once, inside its window. Done beats every other
 * state: a paper they have submitted is done whether or not its window is
 * still open.
 */
export function seriesState(
  item: {opensAt: Date; closesAt: Date},
  submitted: boolean,
  now: Date,
): SeriesItemState {
  if (submitted) return 'done';
  if (now < item.opensAt) return 'upcoming';
  if (now > item.closesAt) return 'closed';
  return 'open';
}

async function latestAttempts(userId: string, paperIds: string[]) {
  const rows = await prisma.attempt.findMany({
    where: {userId, paperId: {in: paperIds}, isPreview: false},
    orderBy: {startedAt: 'desc'},
    select: {
      id: true,
      paperId: true,
      status: true,
      scoreTotal: true,
      scoreAuto: true,
      manualPending: true,
    },
  });

  const byPaper = new Map<
    string,
    {
      submitted: {scoreTotal: number | null; scoreAuto: number | null; manualPending: boolean} | null;
      inProgressId: string | null;
    }
  >();
  for (const row of rows) {
    const entry = byPaper.get(row.paperId) ?? {submitted: null, inProgressId: null};
    if (row.status === AttemptStatus.SUBMITTED && !entry.submitted) entry.submitted = row;
    if (row.status === AttemptStatus.IN_PROGRESS && !entry.inProgressId) entry.inProgressId = row.id;
    byPaper.set(row.paperId, entry);
  }
  return byPaper;
}

export interface MockHistoryRow {
  attemptId: string;
  kind: 'FULL_MOCK' | 'CUSTOM';
  title: string;
  submittedAt: Date;
  /** The total once checked; until then what Q1–Q6 scored. */
  score: number;
  totalMarks: number;
  /** Q7/Q8 still with a teacher: `score` is the auto-checked part only. */
  pending: boolean;
}

export interface MockHistory {
  /** Full board-pattern mocks handed in. */
  fullMocks: number;
  best: MockHistoryRow | null;
  latest: MockHistoryRow | null;
  /** The latest full and custom mocks, newest first. */
  rows: MockHistoryRow[];
}

/**
 * The Mock test tab's record (UI review, 19 Dec 2026).
 *
 * A best score that only counted fully checked papers told a student with
 * forty-eight submitted mocks "Not attempted yet": every one of them was still
 * waiting on Q7/Q8. A paper is counted the moment it is in, at what Q1–Q6
 * scored, and labelled pending until a teacher has read the rest.
 */
export async function mockHistory(userId: string, take = 10): Promise<MockHistory> {
  const where = {
    userId,
    status: AttemptStatus.SUBMITTED,
    isPreview: false,
    liveExamId: null,
    paper: {forUserId: userId},
  };
  const [fullMocks, rows, fullScores] = await Promise.all([
    prisma.attempt.count({where: {...where, paper: {forUserId: userId, kind: PaperKind.FULL_MOCK}}}),
    prisma.attempt.findMany({
      where: {...where, paper: {forUserId: userId, kind: {in: [PaperKind.FULL_MOCK, PaperKind.CUSTOM]}}},
      orderBy: {submittedAt: 'desc'},
      take,
      select: historySelect,
    }),
    prisma.attempt.findMany({
      where: {...where, paper: {forUserId: userId, kind: PaperKind.FULL_MOCK}},
      select: historySelect,
    }),
  ]);

  const view = rows.map(toHistoryRow);
  const full = fullScores.map(toHistoryRow);
  const best = full.reduce<MockHistoryRow | null>(
    (top, row) => (top === null || row.score > top.score ? row : top),
    null,
  );
  const latest = full.reduce<MockHistoryRow | null>(
    (last, row) => (last === null || row.submittedAt > last.submittedAt ? row : last),
    null,
  );

  return {fullMocks, best, latest, rows: view};
}

const historySelect = {
  id: true,
  submittedAt: true,
  startedAt: true,
  scoreTotal: true,
  scoreAuto: true,
  manualPending: true,
  paper: {select: {kind: true, title: true, totalMarks: true}},
} as const;

export function toHistoryRow(row: {
  id: string;
  submittedAt: Date | null;
  startedAt: Date;
  scoreTotal: number | null;
  scoreAuto: number | null;
  manualPending: boolean;
  paper: {kind: PaperKind; title: string; totalMarks: number};
}): MockHistoryRow {
  return {
    attemptId: row.id,
    kind: row.paper.kind === PaperKind.CUSTOM ? 'CUSTOM' : 'FULL_MOCK',
    title: row.paper.title,
    submittedAt: row.submittedAt ?? row.startedAt,
    score: row.scoreTotal ?? row.scoreAuto ?? 0,
    totalMarks: row.paper.totalMarks,
    pending: row.scoreTotal === null && row.manualPending,
  };
}
