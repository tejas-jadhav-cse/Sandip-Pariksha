import type {Metadata} from 'next';
import {notFound, redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {requireUser} from '@/lib/auth/current-user';
import {examResult} from '@/lib/attempts/exam';
import {prisma} from '@/lib/prisma';
import {ResultScreen} from '@/components/exam/ResultScreen';

/**
 * The result of a submitted paper (spec §12.2).
 *
 * Responsive, unlike the exam screen itself: a student who sat the paper in
 * the lab reads the result on the bus. An attempt still in progress is sent
 * back to its paper rather than shown a half-finished score.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('exam');
  return {title: t('resultTitle')};
}

export default async function ResultPage({params}: {params: Promise<{attemptId: string}>}) {
  const {attemptId} = await params;
  const user = await requireUser(`/s/result/${attemptId}`);

  const result = await examResult(user, attemptId);
  if (!result) {
    const open = await stillOpen(user.id, attemptId);
    if (open) redirect(`/s/exam/${attemptId}`);
    notFound();
  }

  return <ResultScreen result={result} />;
}

async function stillOpen(userId: string, attemptId: string): Promise<boolean> {
  const attempt = await prisma.attempt.findFirst({
    where: {id: attemptId, userId},
    select: {status: true},
  });
  return attempt?.status === 'IN_PROGRESS';
}
