import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {getEnv} from '@/lib/env';
import {countByType} from '@/lib/live/control-room';
import {liveQuestionAnalysis, liveReport} from '@/lib/live/report';
import {reportStateOf} from '@/lib/live/reports';
import {
  attendance,
  hasReservedQuestions,
  liveContext,
  recentIntegrityFeed,
} from '@/lib/live/runtime';
import {prisma} from '@/lib/prisma';
import {ControlRoom, type ControlRoomReport} from '@/components/live/ControlRoom';

/**
 * The live-exam control room (spec §12.3).
 *
 * The first picture comes from the server so the page is useful before the
 * socket connects — a teacher opening this thirty seconds before an exam
 * should see the attendance immediately, not a spinner — and so does the
 * integrity feed, which a reload mid-exam used to leave empty. Once the exam
 * has ended, the results — and how each question went (spec §14.3) — are
 * read here too and shown in the page.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{id: string}>;
}): Promise<Metadata> {
  const t = await getTranslations('control');
  const {id} = await params;
  const exam = await prisma.liveExam.findUnique({where: {id}, select: {title: true}});
  return {title: exam ? t('pageTitle', {title: exam.title}) : t('pageTitleFallback')};
}

export default async function ControlRoomPage({params}: {params: Promise<{id: string}>}) {
  await requireAction('liveExam.run');
  const {id} = await params;

  const context = await liveContext(id);
  if (!context) notFound();

  const [initial, feed, reserved, exam, batches, items] = await Promise.all([
    attendance(context),
    recentIntegrityFeed(context.id),
    hasReservedQuestions(context.paperId),
    prisma.liveExam.findUnique({
      where: {id: context.id},
      select: {paper: {select: {title: true, stream: {select: {name: true}}}}},
    }),
    prisma.batch.findMany({
      where: {id: {in: context.batchIds}},
      select: {name: true},
    }),
    prisma.paperItem.findMany({
      where: {paperId: context.paperId},
      select: {question: {select: {type: true, marks: true}}},
    }),
  ]);

  const reservedCount = reserved
    ? await prisma.paperItem.count({
        where: {paperId: context.paperId, question: {status: 'RESERVED'}},
      })
    : 0;

  // What Q1–Q6 are worth on this paper: the part marked the moment a paper
  // is handed in (Q7 and Q8 wait for a teacher).
  const autoMarks = items
    .filter((item) => item.question.type !== 'SHORT' && item.question.type !== 'CODE')
    .reduce((sum, item) => sum + item.question.marks, 0);

  let report: ControlRoomReport | null = null;
  if (context.state === 'ENDED') {
    const [full, analysis] = await Promise.all([
      liveReport(context),
      liveQuestionAnalysis(context),
    ]);
    report = {
      results: full.results.map((row) => ({
        userId: row.userId,
        name: row.name,
        prn: row.prn,
        division: row.division,
        status: row.status,
        scoreAuto: row.scoreAuto,
        scoreTotal: row.scoreTotal,
        manualPending: row.manualPending,
        submitReason: row.submitReason,
        warnings: row.warnings,
      })),
      absentees: full.absentees,
      integrity: countByType(full.flags),
      // Bodies and typed answers are clipped for the page: a Q8 task or a
      // pasted paragraph need not travel sixty times over to be recognised.
      analysis: {
        ...analysis,
        questions: analysis.questions.map((question) => ({
          ...question,
          body: clip(question.body, 400),
          wrongAnswers: question.wrongAnswers.map((wrong) => ({
            ...wrong,
            answer:
              wrong.answer.kind === 'text'
                ? {kind: 'text' as const, text: clip(wrong.answer.text, 160)}
                : wrong.answer,
          })),
        })),
      },
    };
  }

  return (
    <ControlRoom
      exam={{
        id: context.id,
        code: context.code,
        title: context.title,
        paperTitle: exam?.paper.title ?? '',
        streamName: exam?.paper.stream.name ?? '',
        totalMarks: context.totalMarks,
        autoMarks,
        durationMin: context.durationMin,
        batchNames: batches.map((batch) => batch.name),
        scheduledAt: context.scheduledAt.toISOString(),
        warningLimit: context.rules.warningLimit,
      }}
      realtimeUrl={getEnv().REALTIME_URL}
      initial={initial}
      initialFeed={feed}
      reservedQuestions={reservedCount}
      report={report}
      reportState={await reportStateOf(context.id, context.state === 'ENDED')}
    />
  );
}

function clip(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}
