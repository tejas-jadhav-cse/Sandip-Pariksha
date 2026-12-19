import type {Metadata} from 'next';
import {notFound, redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {AccessDenied} from '@/components/auth/AccessDenied';
import {ExamEntry} from '@/components/exam/ExamEntry';
import type {ExamIntroView, ExamPaperView} from '@/components/exam/types';
import {examView} from '@/lib/attempts/exam';
import {guardArea} from '@/lib/auth/guard';
import {getBranding} from '@/lib/branding';
import {shortAttemptFor} from '@/lib/checking/service';
import {getEnv} from '@/lib/env';
import {scoringRules} from '@/lib/scoring';

/**
 * The board-style exam screen (spec §10).
 *
 * The guard sits on the page rather than the `(exam)` layout because only the
 * page knows its own attempt id, and a student who follows an exam link while
 * signed out must come back to that exact paper, not to their home.
 *
 * A submitted attempt goes to its result instead of reopening: a paper that
 * has been handed in cannot be taken again, including by pressing Back.
 *
 * A timed paper whose clock has not started gets its instructions page and
 * nothing else: the questions are drawn into the page only once Start has
 * started the clock (`beginAttempt`), and the browser then refreshes this
 * page to fetch them.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('exam');
  return {title: t('pageTitle')};
}

export default async function ExamScreenPage({params}: {params: Promise<{attemptId: string}>}) {
  const {attemptId} = await params;
  const guard = await guardArea('student', `/s/exam/${attemptId}`);
  if (!guard.allowed) return <AccessDenied user={guard.user} />;

  const view = await examView(guard.user, attemptId);
  if (!view) notFound();
  if (view.status === 'SUBMITTED') redirect(`/s/result/${attemptId}`);

  const [t, common, branding, shortAttempt, scoring] = await Promise.all([
    getTranslations('exam'),
    getTranslations('common'),
    getBranding(),
    shortAttemptFor(view.paperId),
    scoringRules(),
  ]);

  const subject = view.course
    ? t('subjectLine', {course: view.course})
    : t('subjectOnly');
  const settings = {
    integrity: view.settings.integrity,
    warningLimit: view.settings.warningLimit,
    autoSubmitOnLimit: view.settings.autoSubmitOnLimit,
  };
  const questions = view.sections.flatMap((section) => section.questions);

  const intro: ExamIntroView = {
    attemptId: view.attemptId,
    title: view.title,
    subject,
    totalMarks: view.totalMarks,
    durationMin: view.durationMin,
    sectionCount: view.sections.length,
    questionCount: questions.length,
    hasManual: questions.some((question) => question.type === 'SHORT' || question.type === 'CODE'),
    settings,
  };

  // Only what the screen draws, and only once the clock is running.
  const paper: ExamPaperView | null = view.begun
    ? {
        attemptId: view.attemptId,
        title: view.title,
        totalMarks: view.totalMarks,
        deadlineAt: view.deadlineAt,
        serverNow: view.serverNow,
        student: view.student,
        subject,
        sections: view.sections,
        settings,
        rules: {shortAttempt, q7Counted: scoring.q7Counted},
        warnings: view.warnings,
      }
    : null;

  // A live paper goes straight in: every screen in the hall turns over at
  // once (spec §15). So does a timed paper already under way — a student who
  // reloaded has a clock running and has agreed to the rules. An untimed
  // paper has no clock to say so; it is under way once a question was opened.
  const underWay =
    view.liveExamId !== null ||
    (view.durationMin ? view.begun : questions.some((question) => question.visited));

  return (
    <ExamEntry
      intro={intro}
      paper={paper}
      underWay={underWay}
      brand={{
        appName: branding.appName,
        collegeName: branding.collegeName || common('collegeName'),
        logoPath: branding.logoPath,
      }}
      live={
        view.liveExamId ? {liveExamId: view.liveExamId, realtimeUrl: getEnv().REALTIME_URL} : null
      }
    />
  );
}
