import {getFormatter, getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Link} from '@astryxdesign/core/Link';
import {HStack, VStack} from '@astryxdesign/core/Stack';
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
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {type LiveGroup, editRefusal, groupLiveExams, liveAlert} from '@/lib/live/list';
import type {LiveExamRow} from '@/lib/live/service';
import {LIVE_STATE_TONE} from '@/lib/ui/status-tone';
import {LiveRowActions} from './LiveRowActions';
import styles from './Live.module.css';

/**
 * The live exams a teacher has scheduled (spec §12.3), on the Astryx
 * table-filter template (D-137): three groups — running now, coming up,
 * finished — one row per exam, the title a link to its control room.
 *
 * An exam whose state has gone stale says so in its row, with the action
 * that fixes it first: a scheduled time that has passed (reschedule it), a
 * lobby left open for hours (start it, or reschedule or delete it once it is
 * empty), a time that ran out with nobody pressing End (open it and end it).
 *
 * The code is the thing on this screen: it goes on the board at the front of
 * the lab, so it has its own column in the code face.
 */

const GROUPS: LiveGroup[] = ['now', 'upcoming', 'ended'];

export async function LiveListScreen({exams, now}: {exams: LiveExamRow[]; now: Date}) {
  const t = await getTranslations('live');
  const format = await getFormatter();
  const groups = groupLiveExams(exams);

  const when = (date: Date) => format.dateTime(date, {dateStyle: 'medium', timeStyle: 'short'});

  if (exams.length === 0) {
    return (
      <PageFrame title={t('listTitle')} subtitle={t('listSubtitle')}>
        <EmptyState
          icon={<RadioTower size={32} aria-hidden="true" />}
          title={t('emptyTitle')}
          description={t('emptyBody')}
          actions={<Button href="/f/live/new" variant="primary" label={t('create')} />}
        />
      </PageFrame>
    );
  }

  return (
    <PageFrame
      title={t('listTitle')}
      subtitle={t('listSubtitle')}
      actions={<Button href="/f/live/new" variant="primary" label={t('create')} />}
    >
      {GROUPS.filter((group) => groups[group].length > 0).map((group) => (
        <PageSection
          key={group}
          title={t(`group.${group}`, {count: groups[group].length})}
        >
          <Card padding={2}>
            {/* Five columns do not fit a phone: they keep their width and the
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
                  {groups[group].map((exam) => {
                    const alert = liveAlert(exam, now);
                    const canChange =
                      exam.attempts === 0 && editRefusal(exam.state, exam.lastSeenAt, now) === null;

                    // The one action this row most likely needs.
                    const primary =
                      group === 'ended'
                        ? {label: t('results'), href: `/f/live/${exam.id}#results`}
                        : alert?.kind === 'scheduledPassed'
                          ? {label: t('reschedule'), href: `/f/live/${exam.id}/edit`}
                          : {label: t('openControlRoom'), href: `/f/live/${exam.id}`};

                    return (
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
                                at: when(exam.scheduledAt),
                              })}
                            </Text>
                            {alert ? (
                              <Text type="supporting" color="secondary">
                                {t(`alertHint.${alert.kind}`)}
                              </Text>
                            ) : null}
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
                          <HStack gap={1} wrap="wrap">
                            <Badge
                              variant={LIVE_STATE_TONE[exam.state]}
                              label={t(`state.${exam.state}`)}
                            />
                            {alert ? (
                              <Badge
                                variant="orange"
                                label={t(`alert.${alert.kind}`, {since: when(alert.since)})}
                              />
                            ) : null}
                          </HStack>
                        </TableCell>
                        <TableCell>
                          <LiveRowActions
                            id={exam.id}
                            title={exam.title}
                            primary={primary}
                            canChange={canChange}
                            hasResults={group === 'ended'}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </VStack>
          </Card>
        </PageSection>
      ))}
    </PageFrame>
  );
}
