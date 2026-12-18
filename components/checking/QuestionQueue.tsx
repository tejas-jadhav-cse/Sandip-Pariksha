'use client';

import {useRouter, useSearchParams} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {List, ListItem} from '@astryxdesign/core/List';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {Text} from '@astryxdesign/core/Text';
import {ClipboardCheck} from 'lucide-react';
import type {FilterOptionsView, QuestionRowView} from './types';

/**
 * The checking queue, grouped by bank question (D-61), on the Astryx
 * table-filter template (D-137): the filters, then one row per question.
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

  return (
    <VStack gap={4}>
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
        // One list, a row per question — not a card each (D-120).
        <Card padding={2}>
          <List hasDividers>
            {rows.map((row) => (
              <ListItem
                key={row.questionId}
                align="first-line"
                startContent={<Badge variant="neutral" label={row.section} />}
                label={<Text weight="semibold">{row.preview}</Text>}
                description={t('questionMeta', {
                  chapter: row.chapterName,
                  marks: row.marks,
                  papers: row.papers,
                })}
                endContent={
                  <HStack gap={3} vAlign="center">
                    <Text type="supporting" color={row.pending === 0 ? 'secondary' : 'primary'}>
                      {row.pending === 0 ? t('allChecked') : t('answersLeft', {count: row.pending})}
                    </Text>
                    <Button
                      href={`/f/checking/q/${row.questionId}${row.pending === 0 ? '?review=1' : ''}`}
                      variant="secondary"
                      size="sm"
                      label={row.pending > 0 ? t('check') : t('review')}
                    />
                  </HStack>
                }
              />
            ))}
          </List>
        </Card>
      )}
    </VStack>
  );
}

/**
 * The two groupings, as the frame's header tabs. They are links — each view
 * is its own URL — so the strip keeps the navigation pattern, not the
 * tab-panel one.
 */
export function QueueTabs({view}: {view: 'question' | 'paper'}) {
  const t = useTranslations('checking');

  return (
    <TabList value={view} onChange={() => undefined} overflow="auto">
      <Tab value="question" href="/f/checking" label={t('byQuestion')} />
      <Tab value="paper" href="/f/checking?view=paper" label={t('byPaper')} />
    </TabList>
  );
}
