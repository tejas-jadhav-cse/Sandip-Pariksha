import {LiveState, type PaperKind} from '@prisma/client';
import {prisma} from '../prisma';
import {getSetting} from '../settings';
import type {StudentContext} from '../attempts/context';
import {studentAnalytics, type StudentAnalytics} from './student';

/**
 * What a student's home page needs (spec §12.2, design/StudentHome.dc.html).
 *
 * The analytics are the same ones `/s/progress` reads — one source, so the
 * readiness on the home card and the readiness on the progress page can never
 * disagree. What is added here is only what home shows and progress does not:
 * the live exam they can walk into right now, where they left off, and the
 * board date to count down to.
 */

export interface LiveExamCard {
  code: string;
  title: string;
  scheduledAt: Date;
  totalMarks: number;
  durationMin: number | null;
  /** The lobby is open and they may walk in. */
  open: boolean;
}

export interface ContinueLearning {
  chapterCode: string;
  chapterName: string;
  conceptName: string | null;
  conceptsDone: number;
  conceptsTotal: number;
}

export interface StudentHome {
  analytics: StudentAnalytics;
  liveExam: LiveExamCard | null;
  continueLearning: ContinueLearning | null;
  examDate: string;
  unreadNotifications: number;
}

export async function studentHome(context: StudentContext): Promise<StudentHome> {
  const [analytics, batches, examDate, unread] = await Promise.all([
    studentAnalytics(context),
    prisma.batchStudent.findMany({
      where: {studentId: context.userId},
      select: {batchId: true},
    }),
    getSetting('board.examDate'),
    prisma.notification.count({where: {userId: context.userId, readAt: null}}),
  ]);

  const batchIds = batches.map((row) => row.batchId);

  // The next exam they are actually allowed into, lobby open or about to be.
  // Not every scheduled exam — a card offering a door that is locked is worse
  // than no card.
  const live =
    batchIds.length > 0
      ? await prisma.liveExam.findFirst({
          where: {
            batchIds: {hasSome: batchIds},
            state: {in: [LiveState.SCHEDULED, LiveState.LOBBY, LiveState.LIVE]},
            scheduledAt: {gte: new Date(Date.now() - 6 * 3600 * 1000)},
          },
          orderBy: {scheduledAt: 'asc'},
          select: {
            code: true,
            title: true,
            scheduledAt: true,
            state: true,
            paper: {select: {totalMarks: true, durationMin: true}},
          },
        })
      : null;

  return {
    analytics,
    liveExam: live
      ? {
          code: live.code,
          title: live.title,
          scheduledAt: live.scheduledAt,
          totalMarks: live.paper.totalMarks,
          durationMin: live.paper.durationMin,
          open: live.state === LiveState.LOBBY || live.state === LiveState.LIVE,
        }
      : null,
    continueLearning: continueFrom(analytics),
    examDate,
    unreadNotifications: unread,
  };
}

/**
 * Where to send them next: the chapter they are furthest into but have not
 * finished.
 *
 * Deliberately not "the weakest chapter" — that is the weak-concepts card's
 * job, and a home page that only ever points at your worst subject is one you
 * stop opening. This one picks up where the student left off.
 */
function continueFrom(analytics: StudentAnalytics): ContinueLearning | null {
  const started = analytics.chapters
    .filter((chapter) => chapter.conceptsTotal > 0 && chapter.progress < 1)
    .sort((a, b) => b.conceptsAttempted - a.conceptsAttempted);

  const chapter = started[0] ?? analytics.chapters.find((entry) => entry.conceptsTotal > 0);
  if (!chapter) return null;

  const next = chapter.concepts.find((concept) => concept.attempts === 0);

  return {
    chapterCode: chapter.code,
    chapterName: chapter.name,
    conceptName: next?.name ?? null,
    conceptsDone: chapter.conceptsAttempted,
    conceptsTotal: chapter.conceptsTotal,
  };
}

/** The test-series card: how far through the series they are. */
export interface SeriesCard {
  name: string;
  done: number;
  total: number;
  nextPaperId: string | null;
  /** Where the next open paper sits in the series, 1-based. */
  nextPosition: number | null;
  closesAt: Date | null;
  averageScore: number | null;
}

export async function seriesCard(context: StudentContext): Promise<SeriesCard | null> {
  const batches = await prisma.batchStudent.findMany({
    where: {studentId: context.userId},
    select: {batchId: true},
  });
  const batchIds = batches.map((row) => row.batchId);
  if (batchIds.length === 0) return null;

  const series = await prisma.testSeries.findFirst({
    where: {streamId: context.streamId, batchIds: {hasSome: batchIds}},
    select: {
      name: true,
      items: {
        orderBy: {position: 'asc'},
        select: {paperId: true, position: true, opensAt: true, closesAt: true},
      },
    },
  });
  if (!series || series.items.length === 0) return null;

  const paperIds = series.items.map((item) => item.paperId);
  const taken = await prisma.attempt.findMany({
    where: {userId: context.userId, paperId: {in: paperIds}, status: 'SUBMITTED'},
    select: {paperId: true, scoreTotal: true},
  });

  const takenIds = new Set(taken.map((row) => row.paperId));

  // The next paper they can actually sit — not simply the next one they have
  // not sat. A series paper has a window, and offering "Start paper" on one
  // that closed last week sends a student to a refusal and makes the card a
  // liar. With nothing open the card still shows how far through they are.
  const now = new Date();
  const next = series.items.find(
    (item) => !takenIds.has(item.paperId) && item.opensAt <= now && item.closesAt >= now,
  );

  const scored = taken.filter((row) => row.scoreTotal !== null);

  return {
    name: series.name,
    done: takenIds.size,
    total: series.items.length,
    nextPaperId: next?.paperId ?? null,
    nextPosition: next?.position ?? null,
    closesAt: next?.closesAt ?? null,
    averageScore:
      scored.length > 0
        ? scored.reduce((sum, row) => sum + (row.scoreTotal ?? 0), 0) / scored.length
        : null,
  };
}

/** Paper kinds as the "Recent results" table labels them. */
export const KIND_LABEL: Record<PaperKind, string> = {
  FULL_MOCK: 'mock',
  MODEL: 'model',
  PYQ: 'pyq',
  SERIES: 'series',
  LIVE: 'live',
  CUSTOM: 'custom',
  CHAPTER: 'practice',
  CONCEPT: 'practice',
  QUICK: 'practice',
  PRACTICE: 'practice',
};
