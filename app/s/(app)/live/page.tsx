import type {Metadata} from 'next';
import {getFormatter, getTranslations} from 'next-intl/server';
import {requireUser} from '@/lib/auth/current-user';
import {todayForStudent} from '@/lib/live/join';
import {prisma} from '@/lib/prisma';
import {JoinLiveScreen} from '@/components/live/JoinLiveScreen';

/**
 * Live exam (v2 §5): join with a code, or from today's list for the class.
 * The student is already signed in with their own PRN — the code finds the
 * exam, it never stands in for who they are.
 *
 * The list is read fresh every 30 seconds by the screen (a router refresh),
 * so "Starts in 3 h 5 min" counts down and Join appears when the lobby opens
 * without anyone reloading. An exam that has ended links to this student's
 * result.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('join');
  return {title: t('title')};
}

export default async function JoinLivePage({
  searchParams,
}: {
  searchParams: Promise<{code?: string; error?: string}>;
}) {
  const user = await requireUser('/s/live');
  const {code, error} = await searchParams;
  const t = await getTranslations('join');
  const format = await getFormatter();
  const today = await todayForStudent(user.id);

  // The student's own paper in each exam that has ended, for its result.
  const ended = today.filter((exam) => exam.state === 'ended').map((exam) => exam.code);
  const results =
    ended.length === 0
      ? []
      : await prisma.attempt.findMany({
          where: {userId: user.id, status: 'SUBMITTED', liveExam: {code: {in: ended}}},
          select: {id: true, liveExam: {select: {code: true}}},
        });
  const resultFor = new Map(results.map((row) => [row.liveExam?.code, row.id]));

  const startsIn = (minutes: number) =>
    minutes >= 60
      ? t('status.startsInHours', {hours: Math.floor(minutes / 60), minutes: minutes % 60})
      : t('status.startsIn', {minutes});

  return (
    <JoinLiveScreen
      initialCode={code ?? ''}
      initialError={
        error === 'nomatch' || error === 'started' || error === 'limited' ? error : null
      }
      today={today.map((exam) => ({
        code: exam.code,
        title: exam.title,
        time: format.dateTime(exam.scheduledAt, {hour: 'numeric', minute: '2-digit'}),
        status:
          exam.state === 'upcoming' ? startsIn(exam.minutesToStart) : t(`status.${exam.state}`),
        state: exam.state,
        canJoin: exam.canJoin,
        resultId: exam.state === 'ended' ? (resultFor.get(exam.code) ?? null) : null,
      }))}
    />
  );
}
