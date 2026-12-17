'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Table, pixel} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import styles from '@/components/analytics/Analytics.module.css';

/**
 * Academic years (spec §12.4 `/sa/years`): the list, a new year, and close or
 * reopen. Promotion from 11th to 12th is Phase 2 and is not offered.
 */
// A type, not an interface: the Table wants rows with an index signature.
export type YearRow = {
  id: string;
  label: string;
  status: 'OPEN' | 'CLOSED';
  students: number;
  batches: number;
};

type Result = {ok: true} | {ok: false; message: string};

export function YearsScreen({
  years,
  create,
  setStatus,
}: {
  years: YearRow[];
  create: (label: string) => Promise<Result>;
  setStatus: (id: string, status: 'OPEN' | 'CLOSED') => Promise<Result>;
}) {
  const t = useTranslations('adminYears');
  const router = useRouter();
  const [label, setLabel] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const run = (work: () => Promise<Result>, after?: () => void) =>
    startTransition(async () => {
      const result = await work();
      if (result.ok) {
        setProblem(null);
        after?.();
        router.refresh();
      } else {
        setProblem(result.message);
      }
    });

  const columns = [
    {key: 'label', header: t('columnYear')},
    {
      key: 'status',
      header: t('columnStatus'),
      width: pixel(130),
      renderCell: (year: YearRow) =>
        year.status === 'OPEN' ? (
          <Badge variant="success" label={t('open')} />
        ) : (
          <Badge variant="neutral" label={t('closed')} />
        ),
    },
    {
      key: 'students',
      header: t('columnStudents'),
      width: pixel(110),
      renderCell: (year: YearRow) => <Text>{year.students}</Text>,
    },
    {
      key: 'batches',
      header: t('columnBatches'),
      width: pixel(110),
      renderCell: (year: YearRow) => <Text>{year.batches}</Text>,
    },
    {
      key: 'actions',
      header: '',
      width: pixel(140),
      renderCell: (year: YearRow) => (
        <Button
          variant="ghost"
          size="sm"
          isDisabled={pending}
          label={year.status === 'OPEN' ? t('close') : t('reopen')}
          onClick={() => run(() => setStatus(year.id, year.status === 'OPEN' ? 'CLOSED' : 'OPEN'))}
        />
      ),
    },
  ];

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={0}>
        <Heading level={1}>{t('title')}</Heading>
        <Text color="secondary">{t('subtitle')}</Text>
      </Stack>

      {problem ? <Banner status="error" collapsible={false} title={problem} /> : null}

      <Card padding={0}>
        <Table data={years} columns={columns} idKey="id" density="compact" />
      </Card>

      <Card padding={5}>
        <HStack gap={3} vAlign="end" wrap="wrap">
          <TextInput
            label={t('newYear')}
            description={t('newYearHint')}
            value={label}
            onChange={(value: string) => setLabel(value)}
          />
          <Button
            variant="primary"
            label={t('create')}
            isDisabled={pending || label.trim() === ''}
            onClick={() =>
              run(
                () => create(label),
                () => setLabel(''),
              )
            }
          />
        </HStack>
      </Card>

      <Text type="supporting" color="secondary">
        {t('promotionLater')}
      </Text>
    </Stack>
  );
}
