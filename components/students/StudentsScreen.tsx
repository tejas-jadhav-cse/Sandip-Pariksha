'use client';

import {useEffect, useMemo, useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {LayoutPanel} from '@astryxdesign/core/Layout';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack, VStack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableSelectionToolbar,
  pixel,
  useTablePagination,
  useTableSelection,
  useTableSelectionState,
  useTableSortable,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {Users} from 'lucide-react';
import {
  moveToBatchAction,
  resetPasswordsAction,
  setBlockedAction,
  setClassAction,
  unlockAction,
  type ActionState,
} from '@/app/f/students/actions';
import {
  NO_FILTERS,
  ROLL_STATUSES,
  STUDENT_STATUS_TONE,
  type RollFilters,
  type RollSort,
  asRollStatus,
  daysSince,
  filterRoll,
  hasFilters,
  hiddenSelected,
  pageOf,
  rollStatus,
  sortRoll,
} from '@/lib/students/roll';
import {AddStudentDialog} from './AddStudentDialog';
import {ImportDialog, ImportPanel} from './ImportPanel';
import {SlipPanel} from './SlipPanel';
import {
  BlockDialog,
  MoveToBatchDialog,
  ResetPasswordsDialog,
  SetClassDialog,
} from './StudentDialogs';
import styles from './StudentsScreen.module.css';
import {useLeaveWarning, useStudentAction} from './useStudentAction';
import {PageFrame} from '@/components/layout/PageFrame';
import {
  CourseContent,
  CourseTabs,
  hasCourseTabs,
  type CourseOption,
} from '@/components/shell/CourseSwitcher';
import type {FilterOptions, ImportView, SlipBrandingView, StudentView} from './types';

/**
 * Students, import and login slips — design/FacultyStudents.dc.html, on the
 * Astryx table-filter template (D-137): filters over the table, the bulk
 * actions in the table's own selection toolbar, and the slip preview in the
 * frame's end panel on a wide screen (under the table on a narrow one) once
 * there is something to print.
 *
 * One client component owns the selection, because four things act on it: the
 * toolbar above the table, the bulk dialogs, and the slip panel beside it.
 * Filtering, sorting and paging happen here too, over the whole roll
 * (DECISIONS.md D-27, `lib/students/roll.ts`), so a teacher who filters to one
 * division keeps the people they already ticked in another — and the toolbar
 * says how many of them the filters are hiding.
 *
 * The filters are mirrored into the address bar (without a server round
 * trip), so a link such as the dashboard's `?status=inactive` opens the roll
 * already filtered.
 *
 * Everything that writes goes through a server action, and every one of those
 * checks the capability again before it touches a row (spec §6). Each says
 * how it went in a toast.
 */

type OpenDialog = 'none' | 'class' | 'batch' | 'reset' | 'block' | 'add' | 'import';

const PAGE_SIZES = [25, 50, 100];

export function StudentsScreen({
  courses,
  students,
  options,
  importJob,
  branding,
  mayIssuePasswords,
}: {
  /** The course tabs above the roll (D-122). */
  courses: CourseOption[];
  students: StudentView[];
  options: FilterOptions;
  importJob: ImportView | null;
  branding: SlipBrandingView;
  mayIssuePasswords: boolean;
}) {
  const t = useTranslations('students');
  const params = useSearchParams();

  const [filters, setFilters] = useState<RollFilters>(() => ({
    search: params.get('q') ?? '',
    division: params.get('division') || null,
    batchId: params.get('batch') || null,
    status: asRollStatus(params.get('status')),
  }));
  const [sort, setSort] = useState<RollSort | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<OpenDialog>('none');
  const [slips, setSlips] = useState<{token: string; count: number; taken: boolean} | null>(null);
  const {run, isPending} = useStudentAction();

  // Freshly issued passwords live only behind the slip link: warn before the
  // page goes while they have not been downloaded.
  useLeaveWarning(Boolean(slips && !slips.taken));

  // The dashboard's "Import students" lands here with ?open=import.
  useEffect(() => {
    if (params.get('open') !== 'import') return;
    setDialog('import');
    const url = new URL(window.location.href);
    url.searchParams.delete('open');
    window.history.replaceState(null, '', url);
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Changes the filters, back to page one, and writes them to the address. */
  const filterBy = (change: Partial<RollFilters>): void => {
    const next = {...filters, ...change};
    setFilters(next);
    setPage(1);
    const url = new URL(window.location.href);
    const write = (key: string, value: string | null) =>
      value ? url.searchParams.set(key, value) : url.searchParams.delete(key);
    write('q', next.search.trim() || null);
    write('division', next.division);
    write('batch', next.batchId);
    write('status', next.status);
    window.history.replaceState(null, '', url);
  };

  const matching = useMemo(
    () => sortRoll(filterRoll(students, filters), sort),
    [students, filters, sort],
  );
  const shown = pageOf(matching, page, pageSize);

  const {selectionConfig, selectionState} = useTableSelectionState({
    data: shown.rows,
    idKey: 'userId',
    selectedKeys,
    setSelectedKeys,
  });
  const selectionPlugin = useTableSelection({
    ...selectionConfig,
    getRowLabel: (student: StudentView) => student.fullName,
  });
  const sortPlugin = useTableSortable<StudentView>({
    sort: sort ? [sort] : [],
    onSortChange: (next) => {
      const first = next[0];
      setSort(
        first ? {sortKey: first.sortKey as RollSort['sortKey'], direction: first.direction} : null,
      );
      setPage(1);
    },
  });
  const paginationPlugin = useTablePagination<StudentView>({
    page: shown.page,
    onPageChange: setPage,
    totalItems: matching.length,
    pageSize,
    pageSizeOptions: PAGE_SIZES,
    onPageSizeChange: (size) => {
      setPageSize(size);
      setPage(1);
    },
    position: matching.length > pageSize ? 'below' : 'none',
    label: t('pagination'),
  });

  const selected = useMemo(
    () => students.filter((student) => selectedKeys.has(student.userId)),
    [students, selectedKeys],
  );
  const hidden = hiddenSelected(selectedKeys, matching);
  const selectedMatching = matching.length - countUnselected(matching, selectedKeys);

  const anyLocked = selected.some((student) => student.isLocked);
  const allBlocked =
    selected.length > 0 && selected.every((student) => student.status === 'BLOCKED');
  const ids = selected.map((student) => student.userId);

  const keepSlips = (result: ActionState) => {
    if (result.ok && result.slipToken) {
      setSlips({token: result.slipToken, count: result.count ?? 0, taken: false});
    }
  };

  /**
   * Runs a bulk action over the selection. On success the dialog closes and,
   * unless passwords were issued (the slip panel still names them), the
   * selection clears; either way a toast says what happened.
   */
  const act = (
    action: Parameters<typeof run>[0],
    extra: Record<string, string>,
    success: (result: ActionState) => string,
  ) =>
    run(action, ids, extra, success, (result) => {
      if (!result.ok) return;
      keepSlips(result);
      setDialog('none');
      if (!result.slipToken) setSelectedKeys(new Set());
    });

  const columns = useMemo(
    () => [
      {
        key: 'prn',
        header: t('columnPrn'),
        width: pixel(150),
        sortable: true,
        renderCell: (student: StudentView) => (
          <Text type="code" display="block">
            {student.prn}
          </Text>
        ),
      },
      {
        key: 'fullName',
        header: t('columnName'),
        sortable: true,
        renderCell: (student: StudentView) => (
          <AstryxLink href={`/f/students/${student.userId}`} color="primary" weight="medium">
            {student.fullName}
          </AstryxLink>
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
        width: pixel(140),
        sortable: true,
        renderCell: (student: StudentView) => (
          <Text color="secondary">{lastActiveLabel(student, t)}</Text>
        ),
      },
      {
        key: 'status',
        header: t('columnStatus'),
        width: pixel(120),
        renderCell: (student: StudentView) => {
          const status = rollStatus(student);
          return <Badge variant={STUDENT_STATUS_TONE[status]} label={t(`status_${status}`)} />;
        },
      },
    ],
    [t],
  );

  // The slip preview is the template's detail panel: beside the roll when
  // there is room for both, under it when there is not — and only once there
  // is something to print, so the roll has the width the rest of the time.
  const hasSidePanel = useMediaQuery('(min-width: 1180px)');
  const showSlips = selected.length > 0 || slips !== null;

  const slipPanel = showSlips ? (
    <SlipPanel
      selected={selected}
      branding={branding}
      slipToken={slips?.token}
      issuedCount={slips?.count}
      mayIssuePasswords={mayIssuePasswords}
      isPending={isPending}
      onPrint={() => setDialog('reset')}
      onDownloaded={() => setSlips((current) => (current ? {...current, taken: true} : current))}
    />
  ) : null;

  const isEmptyRoll = students.length === 0;

  return (
    <PageFrame
      width="full"
      title={t('title')}
      subtitle={t('subtitle', {count: students.length})}
      actions={
        <>
          <Button
            variant="secondary"
            href="/api/templates/students"
            label={t('downloadTemplate')}
          />
          <Button variant="secondary" label={t('addStudent')} onClick={() => setDialog('add')} />
          <Button variant="primary" label={t('importButton')} onClick={() => setDialog('import')} />
        </>
      }
      tabs={hasCourseTabs(courses, true) ? <CourseTabs courses={courses} withAll /> : undefined}
      end={
        hasSidePanel && slipPanel ? (
          <LayoutPanel width={340} padding={6} hasDivider label={t('slipPreviewTitle')}>
            {slipPanel}
          </LayoutPanel>
        ) : undefined
      }
    >
      <ImportPanel job={importJob} />

      <CourseContent>
        {isEmptyRoll ? (
          <EmptyState
            icon={<Users size={32} aria-hidden="true" />}
            title={t('emptyTitle')}
            description={t('emptyBody')}
            actions={
              <>
                <Button
                  variant="primary"
                  label={t('emptyImport')}
                  onClick={() => setDialog('import')}
                />
                <Button
                  variant="secondary"
                  label={t('addStudent')}
                  onClick={() => setDialog('add')}
                />
              </>
            }
          />
        ) : (
          <VStack gap={4}>
            <HStack gap={2} wrap="wrap" vAlign="center">
              <TextInput
                label={t('searchLabel')}
                isLabelHidden
                placeholder={t('searchPlaceholder')}
                value={filters.search}
                onChange={(value: string) => filterBy({search: value})}
                width={240}
              />
              <Selector
                label={t('filterDivision')}
                isLabelHidden
                variant="secondary"
                hasClear
                placeholder={t('filterDivision')}
                value={filters.division}
                onChange={(value) => filterBy({division: value})}
                options={options.divisions.map((item) => ({
                  value: item,
                  label: t('divisionOption', {division: item}),
                }))}
              />
              <Selector
                label={t('filterBatch')}
                isLabelHidden
                variant="secondary"
                hasClear
                placeholder={t('filterBatch')}
                value={filters.batchId}
                onChange={(value) => filterBy({batchId: value})}
                options={options.batches.map((batch) => ({value: batch.id, label: batch.name}))}
              />
              <Selector
                label={t('filterStatus')}
                isLabelHidden
                variant="secondary"
                hasClear
                placeholder={t('filterStatus')}
                value={filters.status}
                onChange={(value) => filterBy({status: asRollStatus(value)})}
                options={ROLL_STATUSES.map((status) => ({
                  value: status,
                  label: t(`status_${status}`),
                }))}
              />
              {hasFilters(filters) ? (
                <Button
                  variant="ghost"
                  label={t('clearFilters')}
                  onClick={() => filterBy(NO_FILTERS)}
                />
              ) : null}
              <Text type="supporting" color="secondary">
                {t('matching', {count: matching.length, total: students.length})}
              </Text>
            </HStack>

            <Card padding={0}>
              {selectionState.hasSelection ? (
                <TableSelectionToolbar
                  selection={selectionState}
                  renderSelectionLabel={(count) =>
                    hidden > 0 ? t('selectedHidden', {count, hidden}) : t('selected', {count})
                  }
                  clearLabel={t('clearSelection')}
                  label={t('bulkActions')}
                  startContent={
                    <HStack gap={1} wrap="wrap" vAlign="center">
                      {selectedMatching < matching.length ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          label={t('selectAllMatching', {count: matching.length})}
                          onClick={() =>
                            setSelectedKeys(
                              (current) =>
                                new Set([...current, ...matching.map((row) => row.userId)]),
                            )
                          }
                        />
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        label={t('setClass')}
                        isDisabled={isPending}
                        onClick={() => setDialog('class')}
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        label={t('moveToBatch')}
                        isDisabled={isPending || options.batches.length === 0}
                        onClick={() => setDialog('batch')}
                      />
                      {mayIssuePasswords ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          label={t('resetPasswords')}
                          isDisabled={isPending}
                          onClick={() => setDialog('reset')}
                        />
                      ) : null}
                      {anyLocked ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          label={t('unlock')}
                          isDisabled={isPending}
                          onClick={() =>
                            act(unlockAction, {}, (result) =>
                              t('toast.unlocked', {count: result.count ?? 0}),
                            )
                          }
                        />
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        label={allBlocked ? t('unblock') : t('block')}
                        isDisabled={isPending}
                        onClick={() =>
                          allBlocked
                            ? act(setBlockedAction, {blocked: 'false'}, (result) =>
                                t('toast.unblocked', {count: result.count ?? 0}),
                              )
                            : setDialog('block')
                        }
                      />
                    </HStack>
                  }
                />
              ) : null}

              <Stack className={styles.tableScroll}>
                <Table
                  data={shown.rows}
                  columns={columns}
                  idKey="userId"
                  density="compact"
                  dividers="rows"
                  hasHover
                  textOverflow="truncate"
                  rowCount={matching.length}
                  rowIndexStart={(shown.page - 1) * pageSize + 1}
                  plugins={{
                    selection: selectionPlugin,
                    sort: sortPlugin,
                    pagination: paginationPlugin,
                  }}
                  emptyState={
                    <EmptyState
                      isCompact
                      title={t('noneMatch')}
                      actions={
                        <Button
                          variant="secondary"
                          label={t('clearFilters')}
                          onClick={() => filterBy(NO_FILTERS)}
                        />
                      }
                    />
                  }
                />
              </Stack>
            </Card>

            {hasSidePanel ? null : slipPanel}
          </VStack>
        )}
      </CourseContent>

      <SetClassDialog
        isOpen={dialog === 'class'}
        count={selected.length}
        streams={options.streams}
        isPending={isPending}
        onClose={() => setDialog('none')}
        onConfirm={(change) =>
          act(setClassAction, change, (result) => t('toast.classSet', {count: result.count ?? 0}))
        }
      />
      <MoveToBatchDialog
        isOpen={dialog === 'batch'}
        count={selected.length}
        batches={options.batches}
        isPending={isPending}
        onClose={() => setDialog('none')}
        onConfirm={(batchId) =>
          act(moveToBatchAction, {batchId}, (result) =>
            t('toast.moved', {
              count: result.count ?? 0,
              batch: options.batches.find((batch) => batch.id === batchId)?.name ?? '',
            }),
          )
        }
      />
      <ResetPasswordsDialog
        isOpen={dialog === 'reset'}
        count={selected.length}
        isPending={isPending}
        onClose={() => setDialog('none')}
        onConfirm={() =>
          act(resetPasswordsAction, {}, (result) => t('toast.reset', {count: result.count ?? 0}))
        }
      />
      <BlockDialog
        isOpen={dialog === 'block'}
        count={selected.length}
        isPending={isPending}
        onClose={() => setDialog('none')}
        onConfirm={() =>
          act(setBlockedAction, {blocked: 'true'}, (result) =>
            t('toast.blocked', {count: result.count ?? 0}),
          )
        }
      />

      <AddStudentDialog
        isOpen={dialog === 'add'}
        options={options}
        onClose={() => setDialog('none')}
        onDone={(result) => {
          keepSlips(result);
          setDialog('none');
        }}
      />

      <ImportDialog isOpen={dialog === 'import'} onClose={() => setDialog('none')} />
    </PageFrame>
  );
}

function countUnselected(rows: readonly StudentView[], selected: ReadonlySet<string>): number {
  let count = 0;
  for (const row of rows) if (!selected.has(row.userId)) count += 1;
  return count;
}

type Translate = ReturnType<typeof useTranslations<'students'>>;

function lastActiveLabel(student: StudentView, t: Translate): string {
  if (!student.lastLoginAt) return t('lastActiveNever');

  const days = daysSince(student.lastLoginAt);
  if (days <= 0) return t('lastActiveToday');
  if (days === 1) return t('lastActiveYesterday');
  return t('lastActiveDays', {days});
}
