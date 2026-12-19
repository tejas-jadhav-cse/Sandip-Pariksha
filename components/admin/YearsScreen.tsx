'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {HStack} from '@astryxdesign/core/Stack';
import {Table, pixel} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import type {YearActionResult} from '@/app/sa/(admin)/years/actions';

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

type Result = YearActionResult;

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
  const tCommon = useTranslations('common');
  const router = useRouter();
  const [label, setLabel] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Closing or reopening changes what "the current year" is for everyone,
  // so it is asked first (it used to run on one click).
  const [confirming, setConfirming] = useState<YearRow | null>(null);
  const showToast = useToast();

  const run = (work: () => Promise<Result>, after?: () => void) =>
    startTransition(async () => {
      const result = await work();
      if (result.ok) {
        setProblem(null);
        after?.();
        router.refresh();
      } else {
        setProblem(t(`error.${result.messageKey}`, result.values ?? {}));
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
          <Badge variant="green" label={t('open')} />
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
          onClick={() => setConfirming(year)}
        />
      ),
    },
  ];

  return (
    <PageFrame title={t('title')} subtitle={t('subtitle')}>
      {problem ? <Banner status="error" collapsible={false} title={problem} /> : null}

      <AlertDialog
        isOpen={confirming !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setConfirming(null);
        }}
        title={
          confirming?.status === 'OPEN'
            ? t('confirmCloseTitle', {label: confirming.label})
            : t('confirmReopenTitle', {label: confirming?.label ?? ''})
        }
        description={confirming?.status === 'OPEN' ? t('confirmCloseBody') : t('confirmReopenBody')}
        cancelLabel={tCommon('cancel')}
        actionLabel={confirming?.status === 'OPEN' ? t('close') : t('reopen')}
        actionVariant={confirming?.status === 'OPEN' ? 'destructive' : 'primary'}
        isActionLoading={pending}
        onAction={() => {
          const year = confirming;
          if (!year) return;
          const closing = year.status === 'OPEN';
          run(
            () => setStatus(year.id, closing ? 'CLOSED' : 'OPEN'),
            () => {
              setConfirming(null);
              showToast({
                body: closing
                  ? t('closedToast', {label: year.label})
                  : t('reopenedToast', {label: year.label}),
              });
            },
          );
        }}
      />

      <Card padding={0}>
        <Table data={years} columns={columns} idKey="id" density="compact" dividers="rows" />
      </Card>

      <PageSection title={t('create')} description={t('promotionLater')}>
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
                () => {
                  showToast({body: t('createdToast', {label: label.trim()})});
                  setLabel('');
                },
              )
            }
          />
        </HStack>
      </PageSection>
    </PageFrame>
  );
}
