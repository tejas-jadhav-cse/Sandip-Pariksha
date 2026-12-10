import {notFound} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {requireUser} from '@/lib/auth/current-user';
import {practiceView} from '@/lib/attempts/service';
import {PracticeRunner} from '@/components/practice/PracticeRunner';
import type {RunnerView} from '@/components/practice/types';

/**
 * A chapter test, a concept test or a mistakes run (spec §8.1, §12.2).
 *
 * The timed, board-pattern kinds do not come here: they open in the exam
 * screen at `/s/exam/<attemptId>`, which is desktop-only (spec §10). This page
 * is the responsive one — a student practising on a phone on the bus.
 */

export const dynamic = 'force-dynamic';

export default async function PracticeRunPage({params}: {params: Promise<{attemptId: string}>}) {
  const {attemptId} = await params;
  const user = await requireUser(`/s/practice/run/${attemptId}`);
  const t = await getTranslations('practice');

  const view = await practiceView(user, attemptId);
  if (!view) notFound();

  if (!view.instantFeedback) {
    return (
      <Card padding={6}>
        <Stack gap={3}>
          <Heading level={1}>{view.title}</Heading>
          <Text color="secondary">{t('opensInExamScreen')}</Text>
          <Link href={`/s/exam/${view.attemptId}`}>{t('openExamScreen')}</Link>
        </Stack>
      </Card>
    );
  }

  return (
    <Stack gap={4}>
      <Stack gap={1}>
        <Heading level={1}>{view.title}</Heading>
        <Text color="secondary">
          {t('runSubtitle', {count: view.questions.length, marks: view.totalMarks})}
        </Text>
      </Stack>

      <Card padding={6}>
        <PracticeRunner view={view as RunnerView} />
      </Card>
    </Stack>
  );
}
