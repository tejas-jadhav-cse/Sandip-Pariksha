import {AttemptStatus, type ParticipantStatus, Prisma} from '@prisma/client';
import {readPacked} from '../attempts/packed';
import {itemsOfPaper} from '../attempts/paper-items';
import {shortAttemptFor} from '../checking/service';
import {prisma} from '../prisma';
import {scoringRules} from '../scoring';
import {type AnalysisAnswer, type QuestionAnalysis, analyseLiveExam} from './question-analysis';
import type {LiveContext} from './runtime';

/**
 * What a live exam produced (spec §12.3, §14.4).
 *
 * Three lists, because after an exam a teacher is asked three different
 * questions and each needs its own answer: what did they score, who was not
 * there, and what happened. They export together so one file answers all
 * three — a report with the results but not the absentees invites the exact
 * argument it was meant to settle.
 */

export interface ResultRow {
  userId: string;
  name: string;
  prn: string;
  division: string;
  status: ParticipantStatus;
  scoreAuto: number | null;
  scoreTotal: number | null;
  manualPending: boolean;
  submittedAt: Date | null;
  submitReason: string | null;
  warnings: number;
  minutesUsed: number | null;
}

export interface AbsentRow {
  userId: string;
  name: string;
  prn: string;
  division: string;
}

export interface FlagRow {
  name: string;
  prn: string;
  type: string;
  at: Date;
  countsAsWarning: boolean;
  durationMs: number | null;
}

export interface LiveReport {
  title: string;
  code: string;
  paperTitle: string;
  totalMarks: number;
  startedAt: Date | null;
  endedAt: Date | null;
  results: ResultRow[];
  absentees: AbsentRow[];
  flags: FlagRow[];
}

export async function liveReport(context: LiveContext): Promise<LiveReport> {
  const [exam, allowed, participants, attempts, events] = await Promise.all([
    prisma.liveExam.findUnique({
      where: {id: context.id},
      select: {startedAt: true, endedAt: true, paper: {select: {title: true}}},
    }),
    prisma.studentProfile.findMany({
      where: {batches: {some: {batchId: {in: context.batchIds}}}},
      select: {userId: true, prn: true, fullName: true, division: true},
      orderBy: {prn: 'asc'},
    }),
    prisma.liveParticipant.findMany({
      where: {liveExamId: context.id},
      select: {userId: true, status: true},
    }),
    prisma.attempt.findMany({
      where: {liveExamId: context.id},
      select: {
        id: true,
        userId: true,
        status: true,
        scoreAuto: true,
        scoreTotal: true,
        manualPending: true,
        startedAt: true,
        submittedAt: true,
        submitReason: true,
      },
    }),
    prisma.integrityEvent.findMany({
      where: {attempt: {liveExamId: context.id}},
      orderBy: {at: 'asc'},
      select: {
        type: true,
        at: true,
        countsAsWarning: true,
        durationMs: true,
        attempt: {select: {userId: true}},
      },
    }),
  ]);

  // Somebody who sat it and has since changed batch is still on its report.
  const known = new Set(allowed.map((student) => student.userId));
  const moved = attempts.filter((row) => !known.has(row.userId)).map((row) => row.userId);
  if (moved.length > 0) {
    allowed.push(
      ...(await prisma.studentProfile.findMany({
        where: {userId: {in: moved}},
        select: {userId: true, prn: true, fullName: true, division: true},
      })),
    );
  }

  const byUser = new Map(allowed.map((student) => [student.userId, student]));
  const participantByUser = new Map(participants.map((row) => [row.userId, row]));
  const attemptByUser = new Map(attempts.map((row) => [row.userId, row]));

  const warningsByUser = new Map<string, number>();
  for (const event of events) {
    if (!event.countsAsWarning) continue;
    const userId = event.attempt.userId;
    warningsByUser.set(userId, (warningsByUser.get(userId) ?? 0) + 1);
  }

  const results: ResultRow[] = [];
  const absentees: AbsentRow[] = [];

  for (const student of allowed) {
    const participant = participantByUser.get(student.userId);
    const attempt = attemptByUser.get(student.userId);

    if (!participant || !attempt) {
      absentees.push({
        userId: student.userId,
        name: student.fullName,
        prn: student.prn,
        division: student.division,
      });
      continue;
    }

    results.push({
      userId: student.userId,
      name: student.fullName,
      prn: student.prn,
      division: student.division,
      status: participant.status,
      scoreAuto: attempt.scoreAuto,
      scoreTotal: attempt.scoreTotal,
      manualPending: attempt.manualPending,
      submittedAt: attempt.submittedAt,
      submitReason: attempt.submitReason,
      warnings: warningsByUser.get(student.userId) ?? 0,
      minutesUsed:
        attempt.submittedAt && attempt.status === AttemptStatus.SUBMITTED
          ? Math.max(
              0,
              Math.round((attempt.submittedAt.getTime() - attempt.startedAt.getTime()) / 60_000),
            )
          : null,
    });
  }

  const flags: FlagRow[] = events.map((event) => {
    const student = byUser.get(event.attempt.userId);
    return {
      name: student?.fullName ?? '—',
      prn: student?.prn ?? '—',
      type: event.type,
      at: event.at,
      countsAsWarning: event.countsAsWarning,
      durationMs: event.durationMs,
    };
  });

  return {
    title: context.title,
    code: context.code,
    paperTitle: exam?.paper.title ?? '',
    totalMarks: context.totalMarks,
    startedAt: exam?.startedAt ?? null,
    endedAt: exam?.endedAt ?? null,
    results: results.sort((a, b) => a.prn.localeCompare(b.prn)),
    absentees,
    flags,
  };
}

/**
 * Every submitted paper of one exam, with its answers, read in a fixed number of
 * queries — the paper, its questions, the submitted papers and the answers
 * still in rows — whatever the size of the hall, then worked out in memory.
 *
 * Answers come from both places they live (D-116): `Response` rows while any
 * paper of the exam still waits for a mark, and `Attempt.answers` once the
 * exam is ended and checked and its papers have been packed. One exam can be
 * half and half while packing runs, so the papers and the rows are read in
 * one snapshot: a paper packed between two separate reads would otherwise
 * come back with no answers at all.
 */
export async function liveExamPapers(context: Pick<LiveContext, 'id' | 'paperId'>) {
  const submitted = {
    liveExamId: context.id,
    status: AttemptStatus.SUBMITTED,
    isPreview: false,
  } satisfies Prisma.AttemptWhereInput;

  const [items, [attempts, rows], rules, shortAttempt] = await Promise.all([
    itemsOfPaper({id: context.paperId}),
    prisma.$transaction(
      [
        prisma.attempt.findMany({
          where: submitted,
          select: {id: true, userId: true, scoreAuto: true, scoreTotal: true, manualPending: true, answers: true},
        }),
        prisma.response.findMany({
          where: {attempt: {...submitted, answers: {equals: Prisma.DbNull}}},
          select: {
            attemptId: true,
            questionId: true,
            answer: true,
            isCorrect: true,
            marksAwarded: true,
            checkedAt: true,
          },
        }),
      ],
      {isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead},
    ),
    scoringRules(),
    shortAttemptFor(context.paperId),
  ]);

  const questions = await prisma.question.findMany({
    where: {id: {in: [...new Set(items.map((item) => item.questionId))]}},
    select: {
      id: true,
      type: true,
      body: true,
      marks: true,
      options: true,
      answerKey: true,
      acceptedAnswers: true,
      difficulty: true,
      concept: {
        select: {topic: {select: {chapter: {select: {code: true, number: true, name: true}}}}},
      },
    },
  });

  const rowsByAttempt = new Map<string, AnalysisAnswer[]>();
  for (const row of rows) {
    const list = rowsByAttempt.get(row.attemptId) ?? [];
    list.push({
      questionId: row.questionId,
      answer: row.answer,
      isCorrect: row.isCorrect,
      marksAwarded: row.marksAwarded,
      checkedAt: row.checkedAt,
    });
    rowsByAttempt.set(row.attemptId, list);
  }

  return {
    items,
    questions,
    attempts: attempts.map((attempt) => {
      const packed = readPacked(attempt.answers);
      return {
        attemptId: attempt.id,
        userId: attempt.userId,
        scoreAuto: attempt.scoreAuto,
        scoreTotal: attempt.scoreTotal,
        manualPending: attempt.manualPending,
        answers: packed
          ? packed.map((entry) => ({
              questionId: entry.q,
              answer: entry.a,
              isCorrect: entry.c,
              marksAwarded: entry.m,
              checkedAt: entry.at ? new Date(entry.at) : null,
            }))
          : (rowsByAttempt.get(attempt.id) ?? []),
      };
    }),
    rules,
    shortAttempt,
  };
}

export type LiveExamPapers = Awaited<ReturnType<typeof liveExamPapers>>;

/** The question analysis of one exam (spec §14.3). */
export async function liveQuestionAnalysis(context: LiveContext): Promise<QuestionAnalysis> {
  return analyseLiveExam({...(await liveExamPapers(context)), totalMarks: context.totalMarks});
}
