import {AttemptStatus, PaperKind, PubStatus} from '@prisma/client';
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
