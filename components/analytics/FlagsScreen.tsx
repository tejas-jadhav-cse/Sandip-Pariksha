'use client';

import {useState, useTransition} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {ShieldCheck} from 'lucide-react';
import styles from './Analytics.module.css';

/**
 * Integrity flags (spec §12.3).
 *
 * One row per event, newest first, with the filters a teacher actually uses:
 * what is still unreviewed, which exam, which kind of event.
 *
 * Reviewing is the only write, and it takes a note. A flag with a tick and no
 * sentence is worth nothing six months later when somebody asks what
 * happened.
 */

export interface FlagsView {
  rows: {
    id: string;
    at: string;
    typeKey: string;
    duration: string | null;
    countsAsWarning: boolean;
    reviewed: boolean;
    note: string | null;
    studentName: string;
    studentPrn: string;
    userId: string | null;
    paperTitle: string;
    liveExamTitle: string | null;
  }[];
  total: number;
  unreviewed: number;
  liveExams: {id: string; title: string}[];
  types: string[];
  filters: {reviewed: string; type: string; liveExamId: string};
}

export function FlagsScreen({
  view,
  review,
}: {
  view: FlagsView;
  review: (id: string, note: string) => Promise<{ok: boolean}>;
}) {
  const t = useTranslations('flags');
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [pending, startTransition] = useTransition();

  const setFilter = (key: string, value: string) => {
    const params = new URLSearchParams({
      reviewed: view.filters.reviewed,
      type: view.filters.type,
      exam: view.filters.liveExamId,
      [key]: value,
    });
    for (const [name, entry] of [...params]) if (!entry) params.delete(name);
    router.push(`/f/flags${params.size > 0 ? `?${params}` : ''}`);
  };

  return (
    <Stack gap={5} className={styles.page}>
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        <Stack gap={1}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Heading level={1}>{t('title')}</Heading>
            {view.unreviewed > 0 ? (
              <Badge variant="error" label={t('unreviewed', {count: view.unreviewed})} />
            ) : null}
          </HStack>
          <Text color="secondary">{t('subtitle')}</Text>
        </Stack>
      </HStack>

      <HStack gap={2} wrap="wrap" vAlign="end">
        <Selector
          label={t('filterReviewed')}
          value={view.filters.reviewed}
          onChange={(value: string) => setFilter('reviewed', value)}
          options={[
            {value: '', label: t('allFlags')},
            {value: 'no', label: t('onlyUnreviewed')},
            {value: 'yes', label: t('onlyReviewed')},
          ]}
        />
        <Selector
          label={t('filterExam')}
          value={view.filters.liveExamId}
          onChange={(value: string) => setFilter('exam', value)}
          options={[
            {value: '', label: t('allExams')},
            ...view.liveExams.map((exam) => ({value: exam.id, label: exam.title})),
          ]}
        />
        <Selector
          label={t('filterType')}
          value={view.filters.type}
          onChange={(value: string) => setFilter('type', value)}
          options={[
            {value: '', label: t('allTypes')},
            ...view.types.map((type) => ({value: type, label: t(`type.${type}`)})),
          ]}
        />
      </HStack>

      {view.rows.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck size={32} aria-hidden="true" />}
          title={t('noneTitle')}
          description={t('noneBody')}
        />
      ) : (
        <Card padding={0}>
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{t('col.when')}</th>
                  <th>{t('col.student')}</th>
                  <th>{t('col.what')}</th>
                  <th>{t('col.where')}</th>
                  <th>{t('col.status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {view.rows.map((row) => (
                  <tr key={row.id}>
                    <td className={`${styles.muted} ${styles.nowrap}`}>{row.at}</td>
                    <td>
                      {row.userId ? (
                        <Link href={`/f/students/${row.userId}`}>{row.studentName}</Link>
                      ) : (
                        row.studentName
                      )}
                      <div className={`${styles.mono} ${styles.muted}`}>{row.studentPrn}</div>
                    </td>
                    <td>
                      {t(`type.${row.typeKey}`)}
                      {row.duration ? (
                        <span className={styles.muted}> · {row.duration}</span>
                      ) : null}
                    </td>
                    <td className={styles.muted}>{row.liveExamTitle ?? row.paperTitle}</td>
                    <td>
                      <Badge
                        variant={
                          row.reviewed ? 'success' : row.countsAsWarning ? 'error' : 'neutral'
                        }
                        label={
                          row.reviewed
                            ? t('reviewed')
                            : row.countsAsWarning
                              ? t('warning')
                              : t('noted')
                        }
                      />
                      {row.note ? <div className={styles.muted}>{row.note}</div> : null}
                    </td>
                    <td>
                      {open === row.id ? (
                        <HStack gap={2} vAlign="end" wrap="wrap">
                          <TextInput
                            label={t('noteLabel')}
                            value={note}
                            onChange={(value: string) => setNote(value)}
                            placeholder={t('notePlaceholder')}
                            width={240}
                          />
                          <Button
                            size="sm"
                            variant="primary"
                            label={t('save')}
                            isDisabled={pending}
                            onClick={() =>
                              startTransition(async () => {
                                await review(row.id, note);
                                setOpen(null);
                                setNote('');
                                router.refresh();
                              })
                            }
                          />
                        </HStack>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          label={row.reviewed ? t('editNote') : t('markReviewed')}
                          onClick={() => {
                            setOpen(row.id);
                            setNote(row.note ?? '');
                          }}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Text type="supporting" color="secondary">
        {t('showing', {shown: view.rows.length, total: view.total})}
      </Text>
    </Stack>
  );
}
