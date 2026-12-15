'use client';

import Link from 'next/link';
import {useRouter, useSearchParams} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {ClipboardCheck} from 'lucide-react';
import styles from './Checking.module.css';
import type {FilterOptionsView, QuestionRowView} from './types';

/**
 * The checking queue, grouped by bank question (D-61).
 *
 * The default view, because it is the one that makes a mark scheme
 * consistent: the same question, every answer to it, with the model answer
 * fixed on the right. By paper is still there as a second tab, and is the
 * right one for a faculty-built paper where every student sat the same thing.
 *
 * The filters live in the URL so a teacher can send another "Science, this
 * week's mocks" as a link, the same way the question bank works (D-43).
 */

export function QuestionQueue({
  rows,
  options,
  filters,
}: {
  rows: QuestionRowView[];
  options: FilterOptionsView;
  filters: {streamId?: string; batchId?: string; kind?: string; since?: string};
}) {
  const t = useTranslations('checking');
  const router = useRouter();
  const params = useSearchParams();

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value === '') next.delete(key);
    else next.set(key, value);
    next.delete('view'); // this view is the default
    router.replace(`/f/checking?${next.toString()}`);
  };

  const pending = rows.reduce((sum, row) => sum + row.pending, 0);

  return (
    <Stack gap={4}>
      <HStack gap={2} wrap="wrap" vAlign="end">
        <Selector
          label={t('filterStream')}
          value={filters.streamId ?? ''}
          onChange={(value: string) => setFilter('stream', value)}
          options={[
            {value: '', label: t('allStreams')},
            ...options.streams.map((stream) => ({value: stream.id, label: stream.name})),
          ]}
        />
        <Selector
          label={t('filterBatch')}
          value={filters.batchId ?? ''}
          onChange={(value: string) => setFilter('batch', value)}
          options={[
            {value: '', label: t('allBatches')},
            ...options.batches.map((batch) => ({value: batch.id, label: batch.name})),
          ]}
        />
        <Selector
          label={t('filterKind')}
          value={filters.kind ?? ''}
          onChange={(value: string) => setFilter('kind', value)}
          options={[
            {value: '', label: t('allKinds')},
            ...options.kinds.map((kind) => ({value: kind, label: kind.replace(/_/g, ' ')})),
          ]}
        />
        <Selector
          label={t('filterSince')}
          value={filters.since ?? ''}
          onChange={(value: string) => setFilter('since', value)}
          options={[
            {value: '', label: t('anyTime')},
            {value: '1', label: t('sinceToday')},
            {value: '7', label: t('sinceWeek')},
            {value: '30', label: t('sinceMonth')},
          ]}
        />
      </HStack>

      {rows.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck size={32} aria-hidden="true" />}
          title={t('emptyTitle')}
          description={t('emptyBody')}
        />
      ) : (
        <Stack gap={3}>
          <Text color="secondary">
            {pending > 0 ? t('queueSubtitle', {count: pending}) : t('queueClear')}
          </Text>

          {/* One list, a row per question — not a card each (D-120). */}
          <Card padding={0}>
            {rows.map((row) => (
              <div key={row.questionId} className={styles.queueRow}>
                <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap">
                  <Stack gap={1} className={styles.questionCell}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Badge variant="neutral" label={row.section} />
                      <Text type="supporting" color="secondary">
                        {t('questionMeta', {
                          chapter: row.chapterName,
                          marks: row.marks,
                          papers: row.papers,
                        })}
                      </Text>
                    </HStack>
                    <Text weight="semibold">{row.preview}</Text>
                  </Stack>

                  <HStack gap={3} vAlign="center">
                    <Text type="supporting" color={row.pending === 0 ? 'secondary' : 'primary'}>
                      {row.pending === 0 ? t('allChecked') : t('answersLeft', {count: row.pending})}
                    </Text>
                    <Button
                      as={Link}
                      href={`/f/checking/q/${row.questionId}${row.pending === 0 ? '?review=1' : ''}`}
                      variant="secondary"
                      size="sm"
                      label={row.pending > 0 ? t('check') : t('review')}
                    />
                  </HStack>
                </HStack>
              </div>
            ))}
          </Card>
        </Stack>
      )}
    </Stack>
  );
}

export function QueueTabs({view}: {view: 'question' | 'paper'}) {
  const t = useTranslations('checking');

  return (
    <HStack gap={2} wrap="wrap">
      <Button
        as={Link}
        href="/f/checking"
        variant={view === 'question' ? 'primary' : 'secondary'}
        size="sm"
        label={t('byQuestion')}
      />
      <Button
        as={Link}
        href="/f/checking?view=paper"
        variant={view === 'paper' ? 'primary' : 'secondary'}
        size="sm"
        label={t('byPaper')}
      />
    </HStack>
  );
}

export function QueueHeading() {
  const t = useTranslations('checking');
  return <Heading level={1}>{t('queueTitle')}</Heading>;
}
