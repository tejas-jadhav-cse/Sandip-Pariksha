'use client';

import {useEffect, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Table, pixel} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {Users} from 'lucide-react';
import {
  type BatchActionState,
  createBatchAction,
  deleteBatchAction,
  renameBatchAction,
} from '@/app/f/batches/actions';
import {PageFrame} from '@/components/layout/PageFrame';
import {BatchMembersDrawer} from './BatchMembersDrawer';
import {useBatchError} from './useBatchError';

/**
 * Batches (spec §12.3) — create, rename, delete, and open one to see and
 * change who is in it. Students also join a batch from the students screen or
 * from an import file.
 *
 * On the Astryx table template (D-137): the title and the one action in the
 * frame's header, the table on its own below. Each row has one action in
 * sight — Members — and the rest behind an Astryx MoreMenu. Every change says
 * how it went in a toast; a refusal shows inside the dialog that asked.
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

type Open = {kind: 'none'} | {kind: 'create'} | {kind: 'rename' | 'delete'; batch: BatchView};

export function BatchesScreen({batches, options}: {batches: BatchView[]; options: BatchOptions}) {
  const t = useTranslations('batches');
  const router = useRouter();
  const showToast = useToast();
  const errorText = useBatchError();

  const [open, setOpen] = useState<Open>({kind: 'none'});
  const [members, setMembers] = useState<BatchView | null>(null);
  const [pending, startTransition] = useTransition();
  const [deleteError, setDeleteError] = useState<BatchActionState>(EMPTY);

  const columns = [
    {
      key: 'name',
      header: t('columnName'),
      renderCell: (batch: BatchView) => <Text weight="medium">{batch.name}</Text>,
    },
    {key: 'streamName', header: t('columnStream'), width: pixel(180)},
    {key: 'academicYearLabel', header: t('columnYear'), width: pixel(130)},
    {
      key: 'studentCount',
      header: t('columnStudents'),
      width: pixel(110),
      renderCell: (batch: BatchView) => <Text hasTabularNumbers>{batch.studentCount}</Text>,
    },
    {
      key: 'actions',
      header: '',
      width: pixel(170),
      renderCell: (batch: BatchView) => (
        <HStack gap={1} vAlign="center" hAlign="end">
          <Button
            variant="secondary"
            size="sm"
            label={t('members')}
            onClick={() => setMembers(batch)}
          />
          <MoreMenu
            label={t('rowActions', {name: batch.name})}
            size="sm"
            alignment="end"
            items={[
              {label: t('rename'), onClick: () => setOpen({kind: 'rename', batch})},
              {
                label: t('delete'),
                variant: 'destructive',
                onClick: () => {
                  setDeleteError(EMPTY);
                  setOpen({kind: 'delete', batch});
                },
              },
            ]}
          />
        </HStack>
      ),
    },
  ];

  const deleting = open.kind === 'delete' ? open.batch : null;

  return (
    <PageFrame
      title={t('title')}
      subtitle={t('subtitle', {count: batches.length})}
      actions={
        <Button variant="primary" label={t('create')} onClick={() => setOpen({kind: 'create'})} />
      }
    >
      {batches.length === 0 ? (
        <EmptyState
          icon={<Users size={32} aria-hidden="true" />}
          title={t('emptyTitle')}
          description={t('none')}
          actions={
            <Button
              variant="primary"
              label={t('create')}
              onClick={() => setOpen({kind: 'create'})}
            />
          }
        />
      ) : (
        <Card padding={0}>
          <Table
            data={batches}
            columns={columns}
            idKey="id"
            density="compact"
            dividers="rows"
            hasHover
          />
        </Card>
      )}

      <BatchFormDialog
        mode="create"
        isOpen={open.kind === 'create'}
        options={options}
        onClose={() => setOpen({kind: 'none'})}
        onDone={(name) => {
          setOpen({kind: 'none'});
          showToast({body: t('toast.created', {name})});
          router.refresh();
        }}
      />

      <BatchFormDialog
        mode="rename"
        isOpen={open.kind === 'rename'}
        batch={open.kind === 'rename' ? open.batch : undefined}
        options={options}
        onClose={() => setOpen({kind: 'none'})}
        onDone={(name) => {
          setOpen({kind: 'none'});
          showToast({body: t('toast.renamed', {name})});
          router.refresh();
        }}
      />

      <AlertDialog
        isOpen={deleting !== null}
        onOpenChange={(next) => (next ? undefined : setOpen({kind: 'none'}))}
        title={t('deleteTitle', {name: deleting?.name ?? ''})}
        description={
          deleteError.ok
            ? t('deleteBody', {count: deleting?.studentCount ?? 0})
            : errorText(deleteError)
        }
        actionLabel={t('delete')}
        isActionLoading={pending}
        onAction={() => {
          const batch = deleting;
          if (!batch) return;
          const formData = new FormData();
          formData.append('id', batch.id);
          startTransition(async () => {
            let result: BatchActionState;
            try {
              result = await deleteBatchAction(EMPTY, formData);
            } catch {
              result = {ok: false, error: 'failed'};
            }
            if (!result.ok) {
              setDeleteError(result);
              return;
            }
            setOpen({kind: 'none'});
            showToast({body: t('toast.deleted', {name: batch.name})});
            router.refresh();
          });
        }}
      />

      <BatchMembersDrawer batch={members} onClose={() => setMembers(null)} />
    </PageFrame>
  );
}

/**
 * New batch, or rename one. The name is required, the course and year are
 * chosen (never cleared to nothing), and a refusal — a name already used that
 * year — shows here in the dialog, not on the page behind it.
 */
function BatchFormDialog({
  mode,
  isOpen,
  batch,
  options,
  onClose,
  onDone,
}: {
  mode: 'create' | 'rename';
  isOpen: boolean;
  batch?: BatchView;
  options: BatchOptions;
  onClose: () => void;
  onDone: (name: string) => void;
}) {
  const t = useTranslations('batches');
  const tCommon = useTranslations('common');
  const errorText = useBatchError();
  const [name, setName] = useState('');
  const [streamId, setStreamId] = useState(options.streams[0]?.id ?? '');
  const [yearId, setYearId] = useState(options.academicYears[0]?.id ?? '');
  const [state, setState] = useState<BatchActionState>(EMPTY);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!isOpen) return;
    setName(mode === 'rename' ? (batch?.name ?? '') : '');
    setStreamId(options.streams[0]?.id ?? '');
    setYearId(options.academicYears[0]?.id ?? '');
    setState(EMPTY);
  }, [isOpen, mode, batch, options]);

  const trimmed = name.trim();
  const isValid =
    trimmed !== '' &&
    (mode === 'rename' ? trimmed !== batch?.name : streamId !== '' && yearId !== '');

  const submit = () => {
    const formData = new FormData();
    if (mode === 'rename') formData.append('id', batch?.id ?? '');
    formData.append('name', trimmed);
    if (mode === 'create') {
      formData.append('streamId', streamId);
      formData.append('academicYearId', yearId);
    }
    startTransition(async () => {
      let result: BatchActionState;
      try {
        result = await (mode === 'create'
          ? createBatchAction(EMPTY, formData)
          : renameBatchAction(EMPTY, formData));
      } catch {
        result = {ok: false, error: 'failed'};
      }
      setState(result);
      if (result.ok) onDone(trimmed);
    });
  };

  return (
    <Dialog isOpen={isOpen} onOpenChange={(next) => (next ? undefined : onClose())} purpose="form">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (isValid && !pending) submit();
        }}
      >
        <Stack gap={4} padding={1}>
          <Heading level={3}>{mode === 'create' ? t('create') : t('rename')}</Heading>
          <TextInput
            label={t('columnName')}
            value={name}
            onChange={setName}
            width="100%"
            isRequired
            hasAutoFocus
          />
          {mode === 'create' ? (
            <>
              <Selector
                label={t('columnStream')}
                value={streamId}
                onChange={setStreamId}
                options={options.streams.map((stream) => ({value: stream.id, label: stream.name}))}
                width="100%"
                isRequired
              />
              <Selector
                label={t('columnYear')}
                value={yearId}
                onChange={setYearId}
                options={options.academicYears.map((year) => ({
                  value: year.id,
                  label: year.label,
                }))}
                width="100%"
                isRequired
              />
            </>
          ) : null}

          {state.ok === false ? (
            <Banner status="error" collapsible={false} title={errorText(state)} />
          ) : null}

          <HStack gap={2} hAlign="end">
            <Button variant="secondary" label={tCommon('cancel')} onClick={onClose} />
            <Button
              variant="primary"
              type="submit"
              label={mode === 'create' ? t('create') : tCommon('save')}
              isLoading={pending}
              isDisabled={!isValid || pending}
            />
          </HStack>
        </Stack>
      </form>
    </Dialog>
  );
}
