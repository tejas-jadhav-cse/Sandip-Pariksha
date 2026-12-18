'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Table, pixel} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {
  type BatchActionState,
  createBatchAction,
  deleteBatchAction,
  renameBatchAction,
} from '@/app/f/batches/actions';
import {PageFrame} from '@/components/layout/PageFrame';

/**
 * Batches (spec §12.3) — create, rename, delete, and see how many students
 * are in each. Students join a batch from the students screen or from an
 * import file, which is where a teacher is already standing when they think
 * about it.
 *
 * On the Astryx table template (D-137): the title and the one action in the
 * frame's header, the table on its own below.
 */

export type BatchView = {
  id: string;
  name: string;
  academicYearLabel: string;
  streamName: string;
  studentCount: number;
};

export type BatchOptions = {
  academicYears: {id: string; label: string}[];
  streams: {id: string; name: string}[];
};

const EMPTY: BatchActionState = {ok: true};

export function BatchesScreen({batches, options}: {batches: BatchView[]; options: BatchOptions}) {
  const t = useTranslations('batches');
  const tCommon = useTranslations('common');
  const router = useRouter();

  const [dialog, setDialog] = useState<'none' | 'create' | 'rename' | 'delete'>('none');
  const [active, setActive] = useState<BatchView | null>(null);
  const [name, setName] = useState('');
  const [yearId, setYearId] = useState<string | null>(options.academicYears[0]?.id ?? null);
  const [streamId, setStreamId] = useState<string | null>(options.streams[0]?.id ?? null);
  const [state, setState] = useState<BatchActionState>(EMPTY);
  const [pending, startTransition] = useTransition();

  const run = (
    action: (previous: BatchActionState, formData: FormData) => Promise<BatchActionState>,
    fields: Record<string, string>,
  ): void => {
    const formData = new FormData();
    for (const [key, value] of Object.entries(fields)) formData.append(key, value);

    startTransition(async () => {
      const result = await action(EMPTY, formData);
      setState(result);
      if (result.ok) {
        setDialog('none');
        setName('');
        router.refresh();
      }
    });
  };

  const columns = [
    {key: 'name', header: t('columnName')},
    {key: 'streamName', header: t('columnStream'), width: pixel(180)},
    {key: 'academicYearLabel', header: t('columnYear'), width: pixel(130)},
    {
      key: 'studentCount',
      header: t('columnStudents'),
      width: pixel(110),
      renderCell: (batch: BatchView) => <Text>{batch.studentCount}</Text>,
    },
    {
      key: 'actions',
      header: '',
      width: pixel(180),
      renderCell: (batch: BatchView) => (
        <HStack gap={1}>
          <Button
            variant="ghost"
            size="sm"
            label={t('rename')}
            onClick={() => {
              setActive(batch);
              setName(batch.name);
              setDialog('rename');
            }}
          />
          <Button
            variant="ghost"
            size="sm"
            label={t('delete')}
            onClick={() => {
              setActive(batch);
              setDialog('delete');
            }}
          />
        </HStack>
      ),
    },
  ];

  return (
    <PageFrame
      title={t('title')}
      subtitle={t('subtitle', {count: batches.length})}
      actions={
        <Button
          variant="primary"
          label={t('create')}
          onClick={() => {
            setName('');
            setDialog('create');
          }}
        />
      }
    >
      {state.ok === false && state.message ? (
        <Banner status="error" collapsible={false} title={state.message} />
      ) : null}

      <Card padding={0}>
        <Table
          data={batches}
          columns={columns}
          idKey="id"
          density="compact"
          dividers="rows"
          hasHover
          emptyState={<Text color="secondary">{t('none')}</Text>}
        />
      </Card>

      <Dialog
        isOpen={dialog === 'create'}
        onOpenChange={(open) => {
          if (!open) setDialog('none');
        }}
        purpose="form"
      >
        <Stack gap={4} padding={1}>
          <Heading level={3}>{t('create')}</Heading>
          <TextInput label={t('columnName')} value={name} onChange={setName} width="100%" />
          <Selector
            label={t('columnStream')}
            hasClear
            value={streamId}
            onChange={setStreamId}
            options={options.streams.map((stream) => ({value: stream.id, label: stream.name}))}
            width="100%"
          />
          <Selector
            label={t('columnYear')}
            hasClear
            value={yearId}
            onChange={setYearId}
            options={options.academicYears.map((year) => ({value: year.id, label: year.label}))}
            width="100%"
          />
          <HStack gap={2} justify="end">
            <Button
              variant="secondary"
              label={tCommon('cancel')}
              onClick={() => setDialog('none')}
            />
            <Button
              variant="primary"
              label={pending ? tCommon('submitting') : t('create')}
              isDisabled={pending}
              onClick={() =>
                run(createBatchAction, {
                  name,
                  academicYearId: yearId ?? '',
                  streamId: streamId ?? '',
                })
              }
            />
          </HStack>
        </Stack>
      </Dialog>

      <Dialog
        isOpen={dialog === 'rename'}
        onOpenChange={(open) => {
          if (!open) setDialog('none');
        }}
        purpose="form"
      >
        <Stack gap={4} padding={1}>
          <Heading level={3}>{t('rename')}</Heading>
          <TextInput label={t('columnName')} value={name} onChange={setName} width="100%" />
          <HStack gap={2} justify="end">
            <Button
              variant="secondary"
              label={tCommon('cancel')}
              onClick={() => setDialog('none')}
            />
            <Button
              variant="primary"
              label={pending ? tCommon('submitting') : tCommon('save')}
              isDisabled={pending}
              onClick={() => run(renameBatchAction, {id: active?.id ?? '', name})}
            />
          </HStack>
        </Stack>
      </Dialog>

      <Dialog
        isOpen={dialog === 'delete'}
        onOpenChange={(open) => {
          if (!open) setDialog('none');
        }}
        purpose="form"
      >
        <Stack gap={4} padding={1}>
          <Heading level={3}>{t('deleteTitle', {name: active?.name ?? ''})}</Heading>
          <Text color="secondary">{t('deleteBody', {count: active?.studentCount ?? 0})}</Text>
          <HStack gap={2} justify="end">
            <Button
              variant="secondary"
              label={tCommon('cancel')}
              onClick={() => setDialog('none')}
            />
            <Button
              variant="destructive"
              label={pending ? tCommon('submitting') : t('delete')}
              isDisabled={pending}
              onClick={() => run(deleteBatchAction, {id: active?.id ?? ''})}
            />
          </HStack>
        </Stack>
      </Dialog>
    </PageFrame>
  );
}
