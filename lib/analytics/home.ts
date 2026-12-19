import {LiveState, type PaperKind} from '@prisma/client';
import {prisma} from '../prisma';
import {getSetting} from '../settings';
import type {StudentContext} from '../attempts/context';
import {studentAnalytics, type StudentAnalytics} from './student';
import {kolkataDay} from './countdown';

/**
 * What a student's home page needs (spec §12.2, design/StudentHome.dc.html).
 *
 * The analytics are the same ones `/s/progress` reads — one source, so the
 * readiness on the home card and the readiness on the progress page can never
 * disagree. What is added here is only what home shows and progress does not:
 * the live exam they can walk into right now and the board date to count
 * down to.
 */

/**
 * Where today's live exam stands for this student, read the way `/s/live`
 * reads it (lib/live/join.ts): a scheduled exam's lobby takes students from
 * the moment it is scheduled — the first arrival opens it (realtime/server.ts)
 * — so "upcoming" can be entered too. Once it has started, only someone
 * already writing it may go back in (spec §15: no late joiners).
 */
export type LiveCardState = 'upcoming' | 'lobby' | 'live';

export interface LiveExamCard {
  code: string;
  title: string;
  scheduledAt: Date;
  totalMarks: number;
  durationMin: number | null;
  state: LiveCardState;
  /** The lobby will let them in: any time before the start, or back to their paper. */
  canEnter: boolean;
}

export interface StudentHome {
  analytics: StudentAnalytics;
  liveExam: LiveExamCard | null;
  examDate: string;
}

export async function studentHome(context: StudentContext): Promise<StudentHome> {
  const [analytics, batches, examDate] = await Promise.all([
    studentAnalytics(context),
    prisma.batchStudent.findMany({
      where: {studentId: context.userId},
      select: {batchId: true},
    }),
    getSetting('board.examDate'),
  ]);

  const batchIds = batches.map((row) => row.batchId);

  // Today's next exam for one of their batches, on Kolkata's calendar as
  // `/s/live` counts it — the card says "today", so an exam next week is not
  // it. One already under way is kept even if it began before midnight.
  const now = new Date();
  const start = new Date(`${kolkataDay(now)}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 24 * 3600 * 1000);
  const live =
    batchIds.length > 0
      ? await prisma.liveExam.findFirst({
          where: {
            batchIds: {hasSome: batchIds},
            OR: [
              {
                state: {
                  in: [LiveState.SCHEDULED, LiveState.LOBBY, LiveState.LIVE, LiveState.PAUSED],
                },
                scheduledAt: {gte: start, lt: end},
              },
              {
                state: {in: [LiveState.LOBBY, LiveState.LIVE, LiveState.PAUSED]},
                scheduledAt: {gte: new Date(now.getTime() - 6 * 3600 * 1000)},
              },
            ],
          },
          orderBy: {scheduledAt: 'asc'},
          select: {
            code: true,
            title: true,
            scheduledAt: true,
            state: true,
            paper: {select: {totalMarks: true, durationMin: true}},
            participants: {where: {userId: context.userId}, select: {status: true}},
          },
        })
      : null;

  return {
    analytics,
    liveExam: live ? liveCard(live) : null,
    examDate,
  };
}

/** What the live-exam card says, and whether its button opens. Pure. */
export function liveCard(live: {
  code: string;
  title: string;
  scheduledAt: Date;
  state: LiveState;
  paper: {totalMarks: number; durationMin: number | null};
  participants: {status: string}[];
}): LiveExamCard {
  const state: LiveCardState =
    live.state === LiveState.LIVE || live.state === LiveState.PAUSED
      ? 'live'
      : live.state === LiveState.LOBBY
        ? 'lobby'
        : 'upcoming';
  const stillWriting = live.participants.some((row) => !FINISHED.has(row.status));
  return {
    code: live.code,
    title: live.title,
    scheduledAt: live.scheduledAt,
    totalMarks: live.paper.totalMarks,
    durationMin: live.paper.durationMin,
    state,
    canEnter: state === 'live' ? stillWriting : true,
  };
}

/** A participant in one of these has nothing left to go back to. */
const FINISHED: ReadonlySet<string> = new Set(['SUBMITTED', 'AUTO_SUBMITTED', 'REMOVED']);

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
