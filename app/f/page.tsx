import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Placeholder} from '@/components/Placeholder';
import {checkingQueue} from '@/lib/checking/service';

/**
 * The faculty dashboard is M10's. Until then it carries the one thing that
 * cannot wait for it: the checking queue, because a paper sitting unchecked
 * is a student without a total out of eighty (spec §12.3).
 */

export const dynamic = 'force-dynamic';

export default async function FacultyDashboardPage() {
  const t = await getTranslations('checking');
  const papers = await checkingQueue();
  const pending = papers.reduce((sum, paper) => sum + paper.pending, 0);

  return (
    <Stack gap={5}>
      {pending > 0 ? (
        <Card padding={5}>
          <Stack gap={3}>
            <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
              <Stack gap={1}>
                <Heading level={2}>{t('queueTitle')}</Heading>
                <Text color="secondary">{t('queueSubtitle', {count: pending})}</Text>
              </Stack>
              <HStack gap={2} vAlign="center">
                <Badge variant="warning" label={t('pendingCount', {count: pending})} />
                <Button as={Link} href="/f/checking" variant="primary" label={t('openQueue')} />
              </HStack>
            </HStack>

            <Stack gap={1}>
              {papers.slice(0, 4).map((paper) => (
                <HStack key={paper.paperId} gap={3} hAlign="between" vAlign="center">
                  <Text type="supporting">{paper.title}</Text>
                  <Text type="supporting" color="secondary">
                    {t('leftCount', {count: paper.pending})}
                  </Text>
                </HStack>
              ))}
            </Stack>
          </Stack>
        </Card>
      ) : null}

      <Placeholder title="Faculty dashboard" milestone="M10" />
    </Stack>
  );
}
