import {AttemptStatus, PaperKind} from '@prisma/client';
import type {SectionCode} from '../engine/blueprint';
import {type DifficultyMix, isMix, sameMix} from '../engine/difficulty';
import {prisma} from '../prisma';

/**
 * Timed papers a student has opened and not handed in (UI review,
 * 19 Dec 2026).
 *
 * Start on Tests resumes one of these rather than drawing a second paper: a
 * mock abandoned in a closed tab used to stay open and auto-submit later with
 * whatever it held, which read as a bad score the student never chose. The
 * Tests page lists them under "Continue", and Home can do the same with
 * `openTimedAttempts`.
 *
 * Nothing here closes or starts anything; it only says what is open. Closing
 * an expired one is `finishAttempt`'s job (`lib/attempts/service.ts`), which
 * this module must not import — the service imports it.
 */

/** Papers a student starts themselves from Tests (live exams are the teacher's). */
export const SELF_STARTED_KINDS: readonly PaperKind[] = [
  PaperKind.FULL_MOCK,
  PaperKind.CUSTOM,
  PaperKind.MODEL,
  PaperKind.PYQ,
  PaperKind.SERIES,
];

/** What a custom mock was built from, kept in its paper's settings. */
export interface CustomSelection {
  chapterCodes: string[];
  sections: SectionCode[] | null;
  /** The difficulty mix asked for; null is any difficulty. */
  mix: DifficultyMix | null;
}

export function customSelectionOf(settings: unknown): CustomSelection | null {
  const raw = (settings ?? {}) as {custom?: {chapterCodes?: unknown; sections?: unknown; mix?: unknown}};
  const codes = raw.custom?.chapterCodes;
  if (!Array.isArray(codes) || !codes.every((code) => typeof code === 'string')) return null;
  const sections = raw.custom?.sections;
  return {
    chapterCodes: [...codes].sort(),
    sections: Array.isArray(sections) ? ([...sections].sort() as SectionCode[]) : null,
    mix: isMix(raw.custom?.mix) ? raw.custom.mix : null,
  };
}

/** The same chapters, sections and difficulty, in any order. */
export function sameSelection(a: CustomSelection, b: CustomSelection): boolean {
  const list = (values: readonly string[] | null) => (values ? [...values].sort().join('|') : '*');
  return (
    list(a.chapterCodes) === list(b.chapterCodes) &&
    list(a.sections) === list(b.sections) &&
    sameMix(a.mix, b.mix)
  );
}

export interface OpenAttempt {
  attemptId: string;
  paperId: string;
  kind: PaperKind;
  title: string;
  durationMin: number | null;
  /** False until the student pressed Start on the instructions page. */
  begun: boolean;
  deadlineAt: Date | null;
  /** Seconds left on the clock; null before Start. */
  secondsLeft: number | null;
  /** The chapters a custom mock was built from, when recorded. */
  custom: CustomSelection | null;
}

/**
 * Seconds left on an open paper, or null when its clock has not started.
 * Zero or less means it has run out and is waiting to be closed.
 */
export function secondsLeft(deadlineAt: Date | null, now: Date): number | null {
  if (!deadlineAt) return null;
  return Math.floor((deadlineAt.getTime() - now.getTime()) / 1000);
}

/**
 * Every self-started paper this student has open, newest first, expired ones
 * included (`secondsLeft <= 0`) so a caller can close them.
 */
export async function openAttemptsOf(
  userId: string,
  filter: {kinds?: readonly PaperKind[]; paperId?: string} = {},
  now: Date = new Date(),
): Promise<OpenAttempt[]> {
  const rows = await prisma.attempt.findMany({
    where: {
      userId,
      status: AttemptStatus.IN_PROGRESS,
      isPreview: false,
      liveExamId: null,
      ...(filter.paperId ? {paperId: filter.paperId} : {}),
      paper: {kind: {in: [...(filter.kinds ?? SELF_STARTED_KINDS)]}},
    },
    orderBy: {startedAt: 'desc'},
    take: 20,
    select: {
      id: true,
      deadlineAt: true,
      paper: {
        select: {id: true, kind: true, title: true, durationMin: true, settings: true},
      },
    },
  });

  return rows.map((row) => {
    const timed = (row.paper.durationMin ?? 0) > 0;
    return {
      attemptId: row.id,
      paperId: row.paper.id,
      kind: row.paper.kind,
      title: row.paper.title,
      durationMin: row.paper.durationMin,
      begun: !timed || row.deadlineAt !== null,
      deadlineAt: row.deadlineAt,
      secondsLeft: secondsLeft(row.deadlineAt, now),
      custom: row.paper.kind === PaperKind.CUSTOM ? customSelectionOf(row.paper.settings) : null,
    };
  });
}

/**
 * The window of the series item that puts this paper in front of this
 * student, or null when no series of theirs holds it.
 */
export async function seriesWindowFor(scope: {userId: string; streamId: string}, paperId: string) {
  const batches = await prisma.batchStudent.findMany({
    where: {studentId: scope.userId},
    select: {batchId: true},
  });
  if (batches.length === 0) return null;
  return prisma.testSeriesItem.findFirst({
    where: {
      paperId,
      series: {streamId: scope.streamId, batchIds: {hasSome: batches.map((row) => row.batchId)}},
    },
    select: {opensAt: true, closesAt: true},
  });
}

/**
 * The papers to offer under "Continue" (Tests, and Home when it wants them):
 * open, not run out, and still startable — a series paper nobody began whose
 * window has since closed can no longer be started, so it is left out.
 */
export async function openTimedAttempts(
  userId: string,
  now: Date = new Date(),
): Promise<OpenAttempt[]> {
  const open = (await openAttemptsOf(userId, {}, now)).filter(
    (attempt) => attempt.secondsLeft === null || attempt.secondsLeft > 0,
  );

  const kept: OpenAttempt[] = [];
  for (const attempt of open) {
    if (!attempt.begun && attempt.kind !== PaperKind.FULL_MOCK && attempt.kind !== PaperKind.CUSTOM) {
      const paper = await prisma.paper.findUnique({
        where: {id: attempt.paperId},
        select: {streamId: true},
      });
      const window = paper ? await seriesWindowFor({userId, streamId: paper.streamId}, attempt.paperId) : null;
      if (window && (now < window.opensAt || now > window.closesAt)) continue;
    }
    kept.push(attempt);
  }
  return kept;
}
