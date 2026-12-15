import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {RadioTower} from 'lucide-react';
import type {LiveExamRow} from '@/lib/live/service';
import styles from './Live.module.css';

/**
 * The live exams a teacher has scheduled (spec §12.3).
 *
 * The code is the thing on this screen: it goes on the board at the front of
 * the lab, so it is set in the code face and large enough to read from a
 * phone held up to a projector.
 */

const STATE_VARIANT = {
  DRAFT: 'neutral',
  SCHEDULED: 'info',
  LOBBY: 'warning',
  LIVE: 'error',
  PAUSED: 'warning',
  ENDED: 'success',
} as const;

export async function LiveListScreen({exams}: {exams: LiveExamRow[]}) {
  const t = await getTranslations('live');

  return (
    <Stack gap={5} className={styles.page}>
      <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
        <Stack gap={1}>
          <Heading level={1}>{t('listTitle')}</Heading>
          <Text color="secondary">{t('listSubtitle')}</Text>
        </Stack>
        <Button as={Link} href="/f/live/new" variant="primary" label={t('create')} />
      </HStack>

      {exams.length === 0 ? (
        <EmptyState
          icon={<RadioTower size={32} aria-hidden="true" />}
          title={t('emptyTitle')}
          description={t('emptyBody')}
        />
      ) : (
        <Stack gap={3}>
          {exams.map((exam) => (
            <Card key={exam.id} padding={5}>
              <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap">
                <Stack gap={1}>
                  <HStack gap={2} vAlign="center" wrap="wrap">
                    <Badge variant={STATE_VARIANT[exam.state]} label={t(`state.${exam.state}`)} />
                    <Text className={styles.code}>{exam.code}</Text>
                  </HStack>
                  <Heading level={2}>{exam.title}</Heading>
                  <Text type="supporting" color="secondary">
                    {t('listMeta', {
                      stream: exam.streamName,
                      marks: exam.totalMarks,
                      minutes: exam.durationMin ?? 0,
                      at: exam.scheduledAt.toLocaleString(),
                    })}
                  </Text>
                  <Text type="supporting" color="secondary">
                    {t('listBatches', {
                      batches: exam.batches.map((batch) => batch.name).join(', ') || '—',
                      allowed: exam.allowed,
                    })}
                  </Text>
                </Stack>

                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Text type="supporting" color="secondary">
                    {t('studentLink', {code: exam.code})}
                  </Text>
                  <Button
                    as={Link}
                    href={`/f/live/${exam.id}`}
                    variant="primary"
                    label={t('openControlRoom')}
                  />
                </HStack>
              </HStack>
            </Card>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
