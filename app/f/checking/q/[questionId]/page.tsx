import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {questionCheckingView} from '@/lib/checking/by-question';
import {toFilters} from '@/lib/checking/filters';
import {CheckingScreen} from '@/components/checking/CheckingScreen';
import type {CheckingScreenProps} from '@/components/checking/types';

/**
 * Checking one bank question across every paper it appears in (D-61).
 *
 * The same screen as the by-paper route — same locks, same marks, same
 * keyboard — pointed at a different set of answers. The left-hand list is the
 * other questions waiting rather than the rest of one paper, because here
 * there is no "rest of one paper" to speak of.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('checking');
  return {title: t('pageTitle')};
}

export default async function QuestionCheckingPage({
  params,
  searchParams,
}: {
  params: Promise<{questionId: string}>;
  searchParams: Promise<{
    after?: string;
    before?: string;
    review?: string;
    stream?: string;
    batch?: string;
    kind?: string;
    since?: string;
  }>;
}) {
  const user = await requireAction('checking.manage');
  const {questionId} = await params;
  const query = await searchParams;

  const view = await questionCheckingView(user, questionId, {
    after: query.after,
    before: query.before,
    includeChecked: query.review === '1',
    filters: toFilters(query),
  });
  if (!view) notFound();

  // The queue's filters ride along on every step, so Save-and-next keeps
  // walking the answers the queue counted.
  const baseQuery: Record<string, string> = {};
  for (const key of ['stream', 'batch', 'kind', 'since'] as const) {
    if (query[key]) baseQuery[key] = query[key]!;
  }
  const filterSuffix = new URLSearchParams(baseQuery).toString();

  const forBrowser: CheckingScreenProps['view'] = {
    // No paper to go back to: this view is the question, so Save-and-next
    // walks answers across papers and the base path is the question's.
    paperId: '',
    paperTitle: view.answer?.paperTitle ?? '',
    basePath: `/f/checking/q/${questionId}`,
    baseQuery,
    question: view.question,
    questions: view.questions.map((row) => ({
      questionId: row.questionId,
      label: `${row.section} · ${row.preview}`,
      remaining: row.pending,
      total: row.pending + row.checked,
      href: `/f/checking/q/${row.questionId}${filterSuffix ? `?${filterSuffix}` : ''}`,
    })),
    answer: view.answer
      ? {
          attemptId: view.answer.attemptId,
          questionId: view.answer.questionId,
          index: view.answer.index,
          count: view.answer.count,
          studentName: view.answer.studentName,
          answer: view.answer.answer,
          timeSpentS: view.answer.timeSpentS,
          marksAwarded: view.answer.marksAwarded,
          remark: view.answer.remark,
          isCode: view.answer.isCode,
          orOption: view.answer.orOption,
          hints: view.answer.hints,
          counts: view.answer.counts,
          released: view.answer.released,
        }
      : null,
    lockedBy: view.lockedBy ? {name: view.lockedBy.name} : null,
    checked: view.checked,
    total: view.total,
    reviewing: view.reviewing,
    hasPrevious: view.hasPrevious,
  };

  return <CheckingScreen view={forBrowser} />;
}
