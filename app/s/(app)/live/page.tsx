import {getFormatter, getTranslations} from 'next-intl/server';
import {requireUser} from '@/lib/auth/current-user';
import {todayForStudent} from '@/lib/live/join';
import {JoinLiveScreen} from '@/components/live/JoinLiveScreen';

/**
 * Live exam (v2 §5): join with a code, or from today's list for the class.
 * The student is already signed in with their own PRN — the code finds the
 * exam, it never stands in for who they are.
 */

export const dynamic = 'force-dynamic';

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
          exam.state === 'upcoming'
            ? t('status.startsIn', {minutes: exam.minutesToStart})
            : t(`status.${exam.state}`),
        state: exam.state,
        canJoin: exam.canJoin,
      }))}
    />
  );
}
