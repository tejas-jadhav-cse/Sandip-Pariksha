'use client';

import {useMemo, useState, useTransition} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableSelectionToolbar,
  pixel,
  useTableSelection,
  useTableSelectionState,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {
  type ActionState,
  moveToBatchAction,
  resetPasswordsAction,
  setBlockedAction,
  setClassAction,
  unlockAction,
} from '@/app/f/students/actions';
import {AddStudentDialog} from './AddStudentDialog';
import {ImportDialog, ImportPanel} from './ImportPanel';
import {SlipPanel} from './SlipPanel';
import styles from './StudentsScreen.module.css';
import type {FilterOptions, ImportView, SlipBrandingView, StudentView} from './types';

/**
 * Students, import and login slips — design/FacultyStudents.dc.html.
 *
 * One client component owns the selection, because four things act on it: the
 * toolbar above the table, the two bulk dialogs, and the slip panel beside it.
 * Filtering happens here too, over the whole roll (DECISIONS.md D-27), so a
 * teacher who filters to one division keeps the people they already ticked in
 * another.
 *
 * Everything that writes goes through a server action, and every one of those
 * checks the capability again before it touches a row (spec §6).
 */

type OpenDialog = 'none' | 'class' | 'batch' | 'reset' | 'block' | 'add' | 'import';

type BulkAction = (previous: ActionState, formData: FormData) => Promise<ActionState>;

const EMPTY: ActionState = {ok: true};

export function StudentsScreen({
  students,
  options,
  importJob,
  branding,
  mayIssuePasswords,
}: {
  students: StudentView[];
  options: FilterOptions;
  importJob: ImportView | null;
  branding: SlipBrandingView;
  mayIssuePasswords: boolean;
}) {
  const t = useTranslations('students');
  const router = useRouter();

  const [search, setSearch] = useState('');
  const [standard, setStandard] = useState<string | null>(null);
  const [stream, setStream] = useState<string | null>(null);
  const [division, setDivision] = useState<string | null>(null);

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<OpenDialog>('none');
  const [state, setState] = useState<ActionState>(EMPTY);
  const [pending, startTransition] = useTransition();

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return students.filter((student) => {
      if (term && !`${student.prn} ${student.fullName}`.toLowerCase().includes(term)) return false;
      if (standard && student.standard !== Number(standard)) return false;
      if (stream && student.streamCode !== stream) return false;
      if (division && student.division !== division) return false;
      return true;
    });
  }, [students, search, standard, stream, division]);

  const {selectionConfig, selectionState} = useTableSelectionState({
    data: visible,
    idKey: 'userId',
    selectedKeys,
    setSelectedKeys,
  });
  const selectionPlugin = useTableSelection({
    ...selectionConfig,
    getRowLabel: (student: StudentView) => student.fullName,
  });

  const selected = useMemo(
    () => students.filter((student) => selectedKeys.has(student.userId)),
    [students, selectedKeys],
  );

  /**
   * Runs a bulk action over the current selection. The result is held so the
   * screen can say what happened — and, after passwords are issued, carry the
   * one-time token the slips download needs.
   */
  const run = (action: BulkAction, extra?: Record<string, string>): void => {
    const formData = new FormData();
    for (const student of selected) formData.append('userId', student.userId);
    for (const [key, value] of Object.entries(extra ?? {})) formData.append(key, value);

    startTransition(async () => {
      const result = await action(EMPTY, formData);
      setState(result);
      setDialog('none');
      // A selection that produced slips stays, so the aside still names them.
      if (result.ok && !result.slipToken) setSelectedKeys(new Set());
      router.refresh();
    });
  };

  const anyLocked = selected.some((student) => student.isLocked);
  const allBlocked =
    selected.length > 0 && selected.every((student) => student.status === 'BLOCKED');

  const columns = useMemo(
    () => [
      {
        key: 'prn',
        header: t('columnPrn'),
        width: pixel(150),
        renderCell: (student: StudentView) => (
          <Text type="code" display="block">
            {student.prn}
          </Text>
        ),
      },
      {
        key: 'fullName',
        header: t('columnName'),
        renderCell: (student: StudentView) => (
          <Link href={`/f/students/${student.userId}`} className={styles.nameLink}>
            {student.fullName}
          </Link>
        ),
      },
      {key: 'className', header: t('columnClass'), width: pixel(110)},
      {
        key: 'batchNames',
        header: t('columnBatch'),
        width: pixel(150),
        renderCell: (student: StudentView) => (
          <Text color="secondary">{student.batchNames.join(', ') || '—'}</Text>
        ),
      },
      {
        key: 'lastLoginAt',
        header: t('columnLastActive'),
        width: pixel(130),
        renderCell: (student: StudentView) => (
          <Text color="secondary">{lastActiveLabel(student, t)}</Text>
        ),
      },
      {
        key: 'status',
        header: t('columnStatus'),
        width: pixel(120),
        renderCell: (student: StudentView) => {
          const status = statusOf(student);
          return <Badge variant={STATUS_VARIANT[status]} label={t(`status_${status}`)} />;
        },
      },
    ],
    [t],
  );

  return (
    <Stack gap={5} className={styles.page}>
      <HStack justify="between" vAlign="center" wrap="wrap" gap={3}>
        <Stack gap={0}>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('subtitle', {count: students.length})}</Text>
        </Stack>

        <HStack gap={2} wrap="wrap">
          <Button
            variant="secondary"
            size="lg"
            href="/api/templates/students"
            label={t('downloadTemplate')}
          />
          <Button
            variant="secondary"
            size="lg"
            label={t('addStudent')}
            onClick={() => setDialog('add')}
          />
          <Button
            variant="primary"
            size="lg"
            label={t('importButton')}
            onClick={() => setDialog('import')}
          />
        </HStack>
      </HStack>

      <ImportPanel job={importJob} />

      <HStack gap={4} wrap="wrap" className={styles.columns}>
        <Stack className={styles.tableColumn}>
          <Card padding={0}>
            <HStack gap={2} wrap="wrap" vAlign="center" className={styles.filters}>
              <TextInput
                label={t('searchLabel')}
                isLabelHidden
                placeholder={t('searchPlaceholder')}
                value={search}
                onChange={setSearch}
                size="sm"
                width={220}
              />
              <Selector
                label={t('filterStandard')}
                isLabelHidden
                variant="secondary"
                size="sm"
                hasClear
                placeholder={t('filterStandard')}
                value={standard}
                onChange={setStandard}
                options={options.standards.map((number) => ({
                  value: String(number),
                  label: t('standardOption', {number}),
                }))}
              />
              <Selector
                label={t('filterStream')}
                isLabelHidden
                variant="secondary"
                size="sm"
                hasClear
                placeholder={t('filterStream')}
                value={stream}
                onChange={setStream}
                options={options.streams.map((item) => ({value: item.code, label: item.name}))}
              />
              <Selector
                label={t('filterDivision')}
                isLabelHidden
                variant="secondary"
                size="sm"
                hasClear
                placeholder={t('filterDivision')}
                value={division}
                onChange={setDivision}
                options={options.divisions.map((item) => ({
                  value: item,
                  label: t('divisionOption', {division: item}),
                }))}
              />
            </HStack>

            {selectionState.hasSelection ? (
              <Stack className={styles.selectionBar}>
                <TableSelectionToolbar
                  selection={selectionState}
                  renderSelectionLabel={(count) => t('selected', {count})}
                  clearLabel={t('clearSelection')}
                  label={t('bulkActions')}
                  startContent={
                    <HStack gap={1} wrap="wrap" vAlign="center">
                      <Button
                        variant="ghost"
                        size="sm"
                        label={t('setClass')}
                        isDisabled={pending}
                        onClick={() => setDialog('class')}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        label={t('moveToBatch')}
                        isDisabled={pending || options.batches.length === 0}
                        onClick={() => setDialog('batch')}
                      />
                      {mayIssuePasswords ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          label={t('resetPasswords')}
                          isDisabled={pending}
                          onClick={() => setDialog('reset')}
                        />
                      ) : null}
                      {anyLocked ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          label={t('unlock')}
                          isDisabled={pending}
                          onClick={() => run(unlockAction)}
                        />
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        label={allBlocked ? t('unblock') : t('block')}
                        isDisabled={pending}
                        onClick={() =>
                          allBlocked
                            ? run(setBlockedAction, {blocked: 'false'})
                            : setDialog('block')
                        }
                      />
                    </HStack>
                  }
                />
              </Stack>
            ) : null}

            <Stack className={styles.tableScroll}>
              <Table
                data={visible}
                columns={columns}
                idKey="userId"
                density="compact"
                hasHover
                textOverflow="truncate"
                plugins={{selection: selectionPlugin}}
                emptyState={<Text color="secondary">{t('noneMatch')}</Text>}
              />
            </Stack>
          </Card>
        </Stack>

        <Stack gap={3} className={styles.aside}>
          <SlipPanel
            selected={selected}
            branding={branding}
            slipToken={state.slipToken}
            issuedCount={state.count}
            mayIssuePasswords={mayIssuePasswords}
            isPending={pending}
            onPrint={() => setDialog('reset')}
          />

          {state.ok === false && state.message ? (
            <Card padding={3} variant="red">
              <Text>{state.message}</Text>
            </Card>
          ) : null}
        </Stack>
      </HStack>

      <BulkDialogs
        open={dialog}
        onClose={() => setDialog('none')}
        options={options}
        count={selected.length}
        isPending={pending}
        onRun={run}
      />

      <AddStudentDialog
        isOpen={dialog === 'add'}
        options={options}
        onClose={() => setDialog('none')}
        onDone={(result) => {
          setState(result);
          setDialog('none');
          router.refresh();
        }}
      />

      <ImportDialog isOpen={dialog === 'import'} onClose={() => setDialog('none')} />
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

type Status = 'blocked' | 'locked' | 'new' | 'inactive' | 'active';

/**
 * Spec §5.4 wants muted status pills, not solid ones: on a table of three
 * hundred rows a wall of saturated colour is noise. Astryx's semantic variants
 * are solid, and its colour-named variants are the tinted pairs the design
 * uses (`--color-background-green` on `--color-text-green`).
 */
const STATUS_VARIANT: Record<Status, 'red' | 'orange' | 'blue' | 'yellow' | 'green'> = {
  blocked: 'red',
  locked: 'orange',
  new: 'blue',
  inactive: 'yellow',
  active: 'green',
};

/** A student who has not signed in for this long reads as inactive. */
const INACTIVE_AFTER_DAYS = 7;

export function statusOf(student: StudentView): Status {
  if (student.status === 'BLOCKED') return 'blocked';
  if (student.isLocked) return 'locked';
  if (!student.lastLoginAt) return 'new';
  return daysSince(student.lastLoginAt) > INACTIVE_AFTER_DAYS ? 'inactive' : 'active';
}

function daysSince(iso: string): number {
  return Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
}

type Translate = ReturnType<typeof useTranslations<'students'>>;

function lastActiveLabel(student: StudentView, t: Translate): string {
  if (!student.lastLoginAt) return t('lastActiveNever');

  const days = daysSince(student.lastLoginAt);
  if (days <= 0) return t('lastActiveToday');
  if (days === 1) return t('lastActiveYesterday');
  return t('lastActiveDays', {days});
}

// ---------------------------------------------------------------------------
// Bulk dialogs
// ---------------------------------------------------------------------------

function BulkDialogs({
  open,
  onClose,
  options,
  count,
  isPending,
  onRun,
}: {
  open: OpenDialog;
  onClose: () => void;
  options: FilterOptions;
  count: number;
  isPending: boolean;
  onRun: (action: BulkAction, extra?: Record<string, string>) => void;
}) {
  const t = useTranslations('students');
  const [streamCode, setStreamCode] = useState<string | null>(null);
  const [division, setDivision] = useState('');
  const [batchId, setBatchId] = useState<string | null>(null);

  return (
    <>
      <ConfirmDialog
        isOpen={open === 'class'}
        title={t('setClassTitle')}
        description={t('setClassBody', {count})}
        confirmLabel={t('setClass')}
        isPending={isPending}
        onClose={onClose}
        onConfirm={() =>
          onRun(setClassAction, {streamCode: streamCode ?? '', division: division.trim()})
        }
      >
        <Selector
          label={t('filterStream')}
          hasClear
          value={streamCode}
          onChange={setStreamCode}
          placeholder={t('unchanged')}
          options={options.streams.map((item) => ({value: item.code, label: item.name}))}
          width="100%"
        />
        <TextInput
          label={t('filterDivision')}
          value={division}
          onChange={setDivision}
          placeholder={t('unchanged')}
          width="100%"
        />
      </ConfirmDialog>

      <ConfirmDialog
        isOpen={open === 'batch'}
        title={t('moveToBatchTitle')}
        description={t('moveToBatchBody', {count})}
        confirmLabel={t('moveToBatch')}
        isPending={isPending}
        onClose={onClose}
        onConfirm={() => onRun(moveToBatchAction, {batchId: batchId ?? ''})}
      >
        <Selector
          label={t('moveToBatch')}
          hasClear
          value={batchId}
          onChange={setBatchId}
          options={options.batches.map((batch) => ({value: batch.id, label: batch.name}))}
          width="100%"
        />
      </ConfirmDialog>

      <ConfirmDialog
        isOpen={open === 'reset'}
        title={t('resetTitle')}
        description={t('resetBody', {count})}
        confirmLabel={t('resetConfirm', {count})}
        isPending={isPending}
        onClose={onClose}
        onConfirm={() => onRun(resetPasswordsAction)}
      />

      <ConfirmDialog
        isOpen={open === 'block'}
        title={t('blockTitle')}
        description={t('blockBody', {count})}
        confirmLabel={t('block')}
        isDestructive
        isPending={isPending}
        onClose={onClose}
        onConfirm={() => onRun(setBlockedAction, {blocked: 'true'})}
      />
    </>
  );
}

function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel,
  isDestructive,
  isPending,
  onClose,
  onConfirm,
  children,
}: {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  isDestructive?: boolean;
  isPending: boolean;
  onClose: () => void;
  onConfirm: () => void;
  children?: React.ReactNode;
}) {
  const tCommon = useTranslations('common');

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      purpose="form"
    >
      <Stack gap={4} padding={1}>
        <Heading level={3}>{title}</Heading>
        <Text color="secondary">{description}</Text>
        {children}
        <HStack gap={2} justify="end">
          <Button variant="secondary" label={tCommon('cancel')} onClick={onClose} />
          <Button
            variant={isDestructive ? 'destructive' : 'primary'}
            label={isPending ? tCommon('submitting') : confirmLabel}
            isDisabled={isPending}
            onClick={onConfirm}
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}
