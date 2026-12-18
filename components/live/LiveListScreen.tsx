import {getFormatter, getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Link} from '@astryxdesign/core/Link';
import {VStack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {VisuallyHidden} from '@astryxdesign/core/VisuallyHidden';
import {RadioTower} from 'lucide-react';
import {PageFrame} from '@/components/layout/PageFrame';
import type {LiveExamRow} from '@/lib/live/service';
import styles from './Live.module.css';

/**
 * The live exams a teacher has scheduled (spec §12.3), on the Astryx
 * table-filter template (D-137): one row per exam, the title a link to its
 * control room.
 *
 * The code is the thing on this screen: it goes on the board at the front of
 * the lab, so it has its own column in the code face.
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
  const format = await getFormatter();

  return (
    <PageFrame
      title={t('listTitle')}
      subtitle={t('listSubtitle')}
      actions={<Button href="/f/live/new" variant="primary" label={t('create')} />}
    >
      {exams.length === 0 ? (
        <EmptyState
          icon={<RadioTower size={32} aria-hidden="true" />}
          title={t('emptyTitle')}
          description={t('emptyBody')}
        />
      ) : (
        <Card padding={2}>
          {/* Six columns do not fit a phone: they keep their width and the
              table scrolls sideways inside the card. */}
          <VStack className={styles.tableScroll}>
            <Table density="compact" dividers="rows" hasHover>
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>{t('col.exam')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.code')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.batches')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.state')}</TableHeaderCell>
                  <TableHeaderCell>
                    <VisuallyHidden>{t('col.actions')}</VisuallyHidden>
                  </TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {exams.map((exam) => (
                  <TableRow key={exam.id}>
                    <TableCell>
                      <VStack gap={0}>
                        <Link href={`/f/live/${exam.id}`} weight="semibold">
                          {exam.title}
                        </Link>
                        <Text type="supporting" color="secondary">
                          {t('listMeta', {
                            stream: exam.streamName,
                            marks: exam.totalMarks,
                            minutes: exam.durationMin ?? 0,
                            at: format.dateTime(exam.scheduledAt, {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            }),
                          })}
                        </Text>
                      </VStack>
                    </TableCell>
                    <TableCell>
                      <Text type="code" weight="semibold">
                        {exam.code}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text color="secondary">
                        {t('listBatches', {
                          batches: exam.batches.map((batch) => batch.name).join(', ') || '—',
                          allowed: exam.allowed,
                        })}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATE_VARIANT[exam.state]} label={t(`state.${exam.state}`)} />
                    </TableCell>
                    <TableCell>
                      <Button
                        href={`/f/live/${exam.id}`}
                        variant="secondary"
                        size="sm"
                        label={t('openControlRoom')}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </VStack>
        </Card>
      )}
    </PageFrame>
  );
}
