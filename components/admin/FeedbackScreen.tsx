'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Grid} from '@astryxdesign/core/Grid';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Switch} from '@astryxdesign/core/Switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';
import {
  deleteAllFeedbackAction,
  setFacultyFeedbackAction,
  setPilotBatchAction,
  setPilotFeedbackAction,
} from '@/lib/feedback-actions';

/**
 * Pilot feedback for the super admin (Phase 2 §G7, D-140): who is asked,
 * and what they said. Turning collection off hides the button everywhere;
 * the answers stay here until deleted.
 */

export interface FeedbackView {
  enabled: boolean;
  faculty: boolean;
  reach: {students: number; faculty: number};
  batches: {id: string; name: string; course: string; year: string; students: number; pilot: boolean}[];
  stats: {total: number; average: string; students: number; faculty: number};
  rows: {
    id: string;
    at: string;
    role: 'STUDENT' | 'FACULTY' | 'SUPER_ADMIN';
    who: string;
    loginId: string;
    batches: string;
    rating: number;
    confusing: string;
    improve: string;
    page: string;
  }[];
}

export function FeedbackScreen({view}: {view: FeedbackView}) {
  const t = useTranslations('feedbackAdmin');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const run = (action: () => Promise<unknown>) =>
    startTransition(async () => {
      await action();
      router.refresh();
    });

  return (
    <PageFrame
      title={t('title')}
      subtitle={t('subtitle')}
      meta={<Badge variant={view.enabled ? 'success' : 'neutral'} label={view.enabled ? t('on') : t('off')} />}
      actions={
        <Button
          href="/api/feedback/export.csv"
          variant="secondary"
          label={t('download')}
          isDisabled={view.stats.total === 0}
        />
      }
    >
      {message ? <Banner status="success" collapsible={false} title={message} /> : null}

      <PageSection title={t('who')} description={t('whoHint')}>
        <Card padding={5}>
          <VStack gap={4}>
            <Switch
              label={t('collect')}
              description={t('collectHint')}
              value={view.enabled}
              isDisabled={pending}
              onChange={(on) => run(() => setPilotFeedbackAction(on))}
            />
            <Switch
              label={t('askFaculty')}
              description={t('askFacultyHint')}
              value={view.faculty}
              isDisabled={pending}
              onChange={(on) => run(() => setFacultyFeedbackAction(on))}
            />
            <Text type="supporting" color="secondary">
              {view.enabled
                ? t('reach', {students: view.reach.students, faculty: view.faculty ? view.reach.faculty : 0})
                : t('reachOff')}
            </Text>
          </VStack>
        </Card>
      </PageSection>

      <PageSection title={t('batches')} description={t('batchesHint')}>
        {view.batches.length === 0 ? (
          <Text color="secondary">{t('noBatches')}</Text>
        ) : (
          <Card padding={0}>
            <Table density="compact" dividers="rows">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>{t('col.batch')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.course')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.year')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.students')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.pilot')}</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.batches.map((batch) => (
                  <TableRow key={batch.id}>
                    <TableCell>{batch.name}</TableCell>
                    <TableCell>{batch.course}</TableCell>
                    <TableCell>{batch.year}</TableCell>
                    <TableCell>{batch.students}</TableCell>
                    <TableCell>
                      <Switch
                        label={t('pilotFor', {batch: batch.name})}
                        isLabelHidden
                        size="sm"
                        value={batch.pilot}
                        isDisabled={pending}
                        onChange={(on) => run(() => setPilotBatchAction(batch.id, on))}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </PageSection>

      <PageSection
        title={t('answers')}
        description={t('answersHint')}
        actions={
          view.stats.total > 0 ? (
            <Button variant="destructive" size="sm" label={t('deleteAll')} onClick={() => setConfirming(true)} />
          ) : undefined
        }
      >
        <Grid columns={{minWidth: 160, max: 4}} gap={4}>
          <StatTile label={t('stats.total')} value={view.stats.total} />
          <StatTile label={t('stats.average')} value={view.stats.average} unit="/ 5" />
          <StatTile label={t('stats.students')} value={view.stats.students} />
          <StatTile label={t('stats.faculty')} value={view.stats.faculty} />
        </Grid>
        {view.rows.length === 0 ? (
          <Text color="secondary">{t('none')}</Text>
        ) : (
          <Card padding={0}>
            <Table density="compact" dividers="rows">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>{t('col.at')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.who')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.rating')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.confusing')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.improve')}</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <VStack gap={0}>
                        <Text>{row.at}</Text>
                        {row.page ? (
                          <Text type="supporting" color="secondary">
                            {row.page}
                          </Text>
                        ) : null}
                      </VStack>
                    </TableCell>
                    <TableCell>
                      <VStack gap={0}>
                        <HStack gap={2} vAlign="center">
                          <Text>{row.who || t('deletedAccount')}</Text>
                          <Badge
                            variant={row.role === 'FACULTY' ? 'purple' : 'info'}
                            label={row.role === 'FACULTY' ? t('faculty') : t('student')}
                          />
                        </HStack>
                        <Text type="supporting" color="secondary">
                          {[row.loginId, row.batches].filter(Boolean).join(' · ')}
                        </Text>
                      </VStack>
                    </TableCell>
                    <TableCell>{row.rating}</TableCell>
                    <TableCell>{row.confusing || '—'}</TableCell>
                    <TableCell>{row.improve || '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </PageSection>

      <Dialog isOpen={confirming} onOpenChange={setConfirming} purpose="required" width={440}>
        <DialogHeader title={t('deleteTitle', {count: view.stats.total})} />
        <VStack gap={4} padding={1}>
          <Text>{t('deleteBody')}</Text>
          <HStack gap={2} justify="end">
            <Button variant="secondary" label={t('cancel')} onClick={() => setConfirming(false)} />
            <Button
              variant="destructive"
              label={t('deleteConfirm')}
              isDisabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const result = await deleteAllFeedbackAction();
                  setConfirming(false);
                  setMessage(t('deleted', {count: result.count}));
                  router.refresh();
                })
              }
            />
          </HStack>
        </VStack>
      </Dialog>
    </PageFrame>
  );
}
