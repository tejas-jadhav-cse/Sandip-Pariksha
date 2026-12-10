import {notFound, redirect} from 'next/navigation';
import {AccessDenied} from '@/components/auth/AccessDenied';
import {ExamEntry} from '@/components/exam/ExamEntry';
import type {ExamPaperView} from '@/components/exam/types';
import {examView} from '@/lib/attempts/exam';
import {guardArea} from '@/lib/auth/guard';
import {getEnv} from '@/lib/env';
import {prisma} from '@/lib/prisma';

/**
 * The board-style exam screen (spec §10).
 *
 * The guard sits on the page rather than the `(exam)` layout because only the
 * page knows its own attempt id, and a student who follows an exam link while
 * signed out must come back to that exact paper, not to their home.
 *
 * A submitted attempt goes to its result instead of reopening: a paper that
 * has been handed in cannot be taken again, including by pressing Back.
 */

export const dynamic = 'force-dynamic';

export default async function ExamScreenPage({params}: {params: Promise<{attemptId: string}>}) {
  const {attemptId} = await params;
  const guard = await guardArea('student', `/s/exam/${attemptId}`);
  if (!guard.allowed) return <AccessDenied user={guard.user} />;

  const view = await examView(guard.user, attemptId);
  if (!view) notFound();
  if (view.status === 'SUBMITTED') redirect(`/s/result/${attemptId}`);

  const paper = await prisma.paper.findUnique({
    where: {id: view.paperId},
    select: {durationMin: true},
  });

  // Only what the screen draws: the server's own view carries a little more
  // (the paper id, the kind) that the browser has no use for.
  const forBrowser: ExamPaperView = {
    attemptId: view.attemptId,
    title: view.title,
    totalMarks: view.totalMarks,
    deadlineAt: view.deadlineAt,
    serverNow: view.serverNow,
    student: view.student,
    subject: view.subject,
    sections: view.sections,
    settings: {
      integrity: view.settings.integrity,
      warningLimit: view.settings.warningLimit,
      autoSubmitOnLimit: view.settings.autoSubmitOnLimit,
    },
    warnings: view.warnings,
  };

  return (
    <ExamEntry
      paper={forBrowser}
      durationMin={paper?.durationMin ?? null}
      skipInstructions={view.liveExamId !== null}
      live={
        view.liveExamId ? {liveExamId: view.liveExamId, realtimeUrl: getEnv().REALTIME_URL} : null
      }
    />
  );
}
