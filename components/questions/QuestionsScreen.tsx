'use client';

import {useEffect, useMemo, useRef, useState, useTransition} from 'react';
import {usePathname, useRouter, useSearchParams} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {Divider} from '@astryxdesign/core/Divider';
import {Drawer} from '@astryxdesign/core/Drawer';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {InfoTip} from '@astryxdesign/core/InfoTip';
import {LayoutPanel} from '@astryxdesign/core/Layout';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {Pagination} from '@astryxdesign/core/Pagination';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack, VStack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableSelectionToolbar,
  pixel,
  proportional,
  useTableSelection,
  useTableSelectionState,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {
  type QuestionActionState,
  loadQuestionAction,
  setQuestionStatusAction,
  setQuestionStatusForSearchAction,
} from '@/app/f/questions/actions';
import {QUESTION_TYPES} from '@/lib/questions/definition';
import {WAITING} from '@/lib/questions/query';
import {PUB_STATUS_TONE} from '@/lib/ui/status-tone';
import {ImportDialog, ImportPanel} from './ImportPanel';
import {QuestionEditor} from './QuestionEditor';
import styles from './QuestionsScreen.module.css';
import {useQuestionError} from './useQuestionError';
import {PageFrame} from '@/components/layout/PageFrame';
import {CourseContent, CourseTabs, hasCourseTabs} from '@/components/shell/CourseSwitcher';
import {ContextBar, type StructureContext} from '@/components/structure/ContextBar';
import type {
  CoverageRowView,
  DifficultyCode,
  FilterOptions,
  ImportView,
  QuestionDetailView,
  QuestionRowView,
  SourceCode,
  StatusCode,
} from './types';

/**
 * The question bank — built in the style of design/FacultyStudents.dc.html,
 * which has no screen of its own for this: filters bar, table, selection
 * toolbar, side panel.
 *
 * Everything that picks rows — the structural filters, the search and the
 * page — goes through the URL and runs in the database, fifty rows a page
 * (spec §12.3). A selection can be widened to every question the filters
 * match ("select all N matching"); the bulk change then re-reads the same
 * address on the server.
 *
 * A row opens the editor from its question text. Approving is one click and
 * says how many it changed; sending back to draft and archiving ask first,
 * because both take questions away from students.
 */

const EMPTY: QuestionActionState = {ok: true};

export interface SelectedFilters {
  stream: string;
  chapter: string | null;
  concept: string | null;
  type: string | null;
  difficulty: string | null;
  source: string | null;
  status: string | null;
  /** 'yes' or 'no': used in a live exam before. */
  used: string | null;
  q: string | null;
}

/** Spec §12.3: a chapter under 60 % is called out, in the error colour. */
const LOW_COVERAGE = 60;

/** Held for a live exam, so not green: approved, but students cannot meet it yet (D-62). */
const STATUS_TONE = {...PUB_STATUS_TONE, RESERVED: 'purple'} as const satisfies Record<
  StatusCode,
  string
>;

type Bulk = 'PUBLISHED' | 'DRAFT' | 'ARCHIVED';

export function QuestionsScreen({
  questions,
  coverage,
  options,
  selected,
  paging,
  waiting,
  mayApprove,
  importJob,
  context,
}: {
  questions: QuestionRowView[];
  coverage: CoverageRowView[];
  options: FilterOptions;
  selected: SelectedFilters;
  paging: {page: number; pageSize: number; total: number};
  /** Drafts and edits sent back for review, in this subject. */
  waiting: number;
  mayApprove: boolean;
  importJob: ImportView | null;
  /** Which subject's bank this is (M10A §2.1). */
  context: StructureContext | null;
}) {
  const t = useTranslations('questions');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const showToast = useToast();
  const errorText = useQuestionError();

  const [search, setSearch] = useState(selected.q ?? '');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [isImportOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<{detail: QuestionDetailView} | null>(null);
  const [isDirty, setDirty] = useState(false);
  const [discard, setDiscard] = useState<(() => void) | null>(null);
  const [confirming, setConfirming] = useState<Bulk | null>(null);
  const [pending, startTransition] = useTransition();
  const [isNavigating, startNavigating] = useTransition();
  // Wide enough for the editor beside the table (the panel and the table's
  // own minimum); below this it opens in a drawer.
  const isWide = useMediaQuery('(min-width: 1200px)');

  // The dashboard's "Upload questions" lands here with ?open=import.
  useEffect(() => {
    if (params.get('open') !== 'import') return;
    setImportOpen(true);
    const url = new URL(window.location.href);
    url.searchParams.delete('open');
    window.history.replaceState(null, '', url);
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A different set of rows is a different selection: "all 240 matching" of
  // the old filters must not carry over to new ones.
  const filterKey = JSON.stringify(selected);
  useEffect(() => {
    setAllMatching(false);
  }, [filterKey]);

  /** Rewrites search parameters and reloads, keeping the rest; back to page 1. */
  const navigate = (change: Record<string, string | null>, replace = false): void => {
    const next = new URLSearchParams(params.toString());
    next.delete('page');
    next.delete('import');
    for (const [name, value] of Object.entries(change)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    const href = `${pathname}?${next.toString()}`;
    startNavigating(() => (replace ? router.replace(href) : router.push(href)));
  };

  const setFilter = (key: keyof SelectedFilters, value: string | null): void => {
    // A chapter or concept from another chapter would filter to nothing.
    if (key === 'chapter') return navigate({chapter: value, concept: null});
    return navigate({[key]: value});
  };

  // The search runs on the server: wait for a pause in typing.
  const searchTimer = useRef<number | undefined>(undefined);
  const onSearch = (value: string): void => {
    setSearch(value);
    window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => navigate({q: value.trim() || null}, true), 400);
  };

  const goToPage = (page: number): void => {
    const next = new URLSearchParams(params.toString());
    if (page > 1) next.set('page', String(page));
    else next.delete('page');
    startNavigating(() => router.push(`${pathname}?${next.toString()}`));
  };

  const {selectionConfig, selectionState} = useTableSelectionState({
    data: questions,
    idKey: 'id',
    selectedKeys,
    setSelectedKeys,
  });
  const selectionPlugin = useTableSelection({
    ...selectionConfig,
    getRowLabel: (question: QuestionRowView) => question.body.slice(0, 60),
  });

  const clearSelection = () => {
    setSelectedKeys(new Set());
    setAllMatching(false);
  };

  const runStatus = (status: Bulk): void => {
    const query = Object.fromEntries(params.entries());
    const ids = [...selectedKeys];

    startTransition(async () => {
      let result: QuestionActionState;
      try {
        if (allMatching) {
          result = await setQuestionStatusForSearchAction(query, status);
        } else {
          const formData = new FormData();
          for (const id of ids) formData.append('id', id);
          formData.append('status', status);
          result = await setQuestionStatusAction(EMPTY, formData);
        }
      } catch {
        result = {ok: false, error: 'failed'};
      }
      setConfirming(null);
      showToast(
        result.ok
          ? {body: t(`toast.status.${status}`, {count: result.count ?? 0})}
          : {body: errorText(result), type: 'error'},
      );
      if (result.ok) clearSelection();
      router.refresh();
    });
  };

  /** Anything that would drop unsaved edits asks first. */
  const guard = (action: () => void): void => {
    if (editing && isDirty) setDiscard(() => action);
    else action();
  };

  const closeEditor = () =>
    guard(() => {
      setEditing(null);
      setDirty(false);
    });

  const openEditor = (id: string): void =>
    guard(() => {
      setDirty(false);
      const formData = new FormData();
      formData.append('id', id);

      startTransition(async () => {
        let result: QuestionActionState;
        try {
          result = await loadQuestionAction(EMPTY, formData);
        } catch {
          result = {ok: false, error: 'failed'};
        }
        if (result.ok && result.detail) setEditing({detail: result.detail});
        else showToast({body: errorText(result), type: 'error'});
      });
    });

  const chaptersForStream = options.chapters.filter(
    (chapter) => chapter.streamId === selected.stream,
  );
  const conceptsForChapter = selected.chapter
    ? options.concepts.filter((concept) => concept.chapterId === selected.chapter)
    : options.concepts;

  const columns = useMemo(
    () => [
      {
        key: 'type',
        header: t('columnType'),
        width: pixel(104),
        renderCell: (question: QuestionRowView) => (
          <Badge variant="neutral" label={t(`typeShort.${question.type}`)} />
        ),
      },
      {
        key: 'body',
        header: t('columnQuestion'),
        width: proportional(1),
        // The row's link to the editor (Astryx: a control in the main cell).
        renderCell: (question: QuestionRowView) => (
          <Stack gap={0}>
            <AstryxLink color="primary" onClick={() => openEditor(question.id)}>
              {question.body}
            </AstryxLink>
            <Text color="secondary" type="supporting" display="block">
              {question.conceptCode} · {question.conceptName}
              {question.codeLanguage ? ` · ${question.codeLanguage}` : ''}
              {question.hasImages ? ` · ${t('hasImage')}` : ''}
            </Text>
          </Stack>
        ),
      },
      {
        key: 'marks',
        header: t('columnMarks'),
        width: pixel(68),
        renderCell: (question: QuestionRowView) => <Text hasTabularNumbers>{question.marks}</Text>,
      },
      {
        key: 'difficulty',
        header: t('columnDifficulty'),
        width: pixel(98),
        renderCell: (question: QuestionRowView) => (
          <Text color="secondary">{t(`difficulty.${question.difficulty}`)}</Text>
        ),
      },
      {
        key: 'liveUses',
        header: t('columnLiveUses'),
        width: pixel(132),
        renderCell: (question: QuestionRowView) =>
          question.liveUses > 0 ? (
            <Badge variant="blue" label={t('liveUses', {count: question.liveUses})} />
          ) : (
            <Text color="secondary">{t('liveUsesNone')}</Text>
          ),
      },
      {
        key: 'status',
        header: t('columnStatus'),
        width: pixel(118),
        renderCell: (question: QuestionRowView) => (
          <Badge variant={STATUS_TONE[question.status]} label={t(`status.${question.status}`)} />
        ),
      },
    ],
    // openEditor reads the latest dirty state through guard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, editing, isDirty],
  );

  const courses = options.streams.map((course) => ({id: course.id, label: course.name}));

  const editor = editing ? (
    <QuestionEditor
      detail={editing.detail}
      options={options}
      mayApprove={mayApprove}
      onDirtyChange={setDirty}
      onClose={closeEditor}
      onSaved={() => {
        setDirty(false);
        setEditing(null);
      }}
    />
  ) : null;
  const editorLabel = t('editTitle');

  const selectedCount = allMatching ? paging.total : selectedKeys.size;
  const isWaiting = selected.status === WAITING;

  return (
    <PageFrame
      title={t('title')}
      subtitle={t('subtitle', {count: paging.total})}
      // The bank belongs to a subject, not to the course (M10A §2.1).
      before={context ? <ContextBar context={context} /> : undefined}
      width="full"
      actions={
        <>
          <Button
            variant="secondary"
            href="/api/templates/questions"
            label={t('downloadTemplate')}
          />
          <Button variant="primary" label={t('importButton')} onClick={() => setImportOpen(true)} />
        </>
      }
      tabs={hasCourseTabs(courses) ? <CourseTabs courses={courses} /> : undefined}
      // The table-filter template's detail panel: the editor opens beside the
      // table on a desktop, and in a drawer where there is no room (D-137).
      end={
        editor && isWide ? (
          <LayoutPanel width={440} padding={4} hasDivider role="complementary" label={editorLabel}>
            {editor}
          </LayoutPanel>
        ) : undefined
      }
    >
      <CourseContent>
        <ImportPanel job={importJob} />

        <CoverageSection rows={coverage} />

        <Card padding={0}>
          <VStack gap={0}>
            <HStack gap={2} wrap="wrap" vAlign="center" padding={4}>
              <TextInput
                label={t('searchLabel')}
                isLabelHidden
                placeholder={t('searchPlaceholder')}
                value={search}
                onChange={onSearch}
                size="sm"
                width={220}
                hasClear
              />
              <Button
                variant={isWaiting ? 'primary' : 'secondary'}
                size="sm"
                label={t('waitingFilter', {count: waiting})}
                onClick={() => setFilter('status', isWaiting ? null : WAITING)}
              />
              <Selector
                label={t('filterChapter')}
                isLabelHidden
                variant="secondary"
                size="sm"
                hasClear
                placeholder={t('filterChapter')}
                value={selected.chapter}
                onChange={(value) => setFilter('chapter', value)}
                options={chaptersForStream.map((chapter) => ({
                  value: chapter.id,
                  label: chapter.label,
                }))}
              />
              <Selector
                label={t('filterConcept')}
                isLabelHidden
                variant="secondary"
                size="sm"
                hasClear
                placeholder={t('filterConcept')}
                value={selected.concept}
                onChange={(value) => setFilter('concept', value)}
                options={conceptsForChapter.map((concept) => ({
                  value: concept.id,
                  label: `${concept.code} · ${concept.label}`,
                }))}
              />
              <Selector
                label={t('filterType')}
                isLabelHidden
                variant="secondary"
                size="sm"
                hasClear
                placeholder={t('filterType')}
                value={selected.type}
                onChange={(value) => setFilter('type', value)}
                options={QUESTION_TYPES.map((type) => ({value: type, label: t(`type.${type}`)}))}
              />
              <Selector
                label={t('filterDifficulty')}
                isLabelHidden
                variant="secondary"
                size="sm"
                hasClear
                placeholder={t('filterDifficulty')}
                value={selected.difficulty}
                onChange={(value) => setFilter('difficulty', value)}
                options={(['EASY', 'MEDIUM', 'HARD'] as DifficultyCode[]).map((value) => ({
                  value,
                  label: t(`difficulty.${value}`),
                }))}
              />
              <Selector
                label={t('filterSource')}
                isLabelHidden
                variant="secondary"
                size="sm"
                hasClear
                placeholder={t('filterSource')}
                value={selected.source}
                onChange={(value) => setFilter('source', value)}
                options={(
                  ['FACULTY', 'PYQ', 'MODEL_PAPER', 'TEXTBOOK', 'SAMPLE'] as SourceCode[]
                ).map((value) => ({value, label: t(`source.${value}`)}))}
              />
              <Selector
                label={t('filterUsed')}
                isLabelHidden
                variant="secondary"
                size="sm"
                hasClear
                placeholder={t('filterUsed')}
                value={selected.used}
                onChange={(value) => setFilter('used', value)}
                options={[
                  {value: 'no', label: t('usedNo')},
                  {value: 'yes', label: t('usedYes')},
                ]}
              />
              <Selector
                label={t('filterStatus')}
                isLabelHidden
                variant="secondary"
                size="sm"
                hasClear
                placeholder={t('filterStatus')}
                value={selected.status}
                onChange={(value) => setFilter('status', value)}
                options={[
                  {value: WAITING, label: t('statusWaiting')},
                  ...(
                    ['DRAFT', 'IN_REVIEW', 'PUBLISHED', 'RESERVED', 'ARCHIVED'] as StatusCode[]
                  ).map((value) => ({value, label: t(`status.${value}`)})),
                ]}
              />
            </HStack>

            <Divider />

            {selectionState.hasSelection || allMatching ? (
              <TableSelectionToolbar
                selection={{
                  ...selectionState,
                  hasSelection: selectionState.hasSelection || allMatching,
                  clearSelection,
                }}
                renderSelectionLabel={() =>
                  allMatching
                    ? t('allMatchingSelected', {count: paging.total})
                    : t('selected', {count: selectedKeys.size})
                }
                clearLabel={t('clearSelection')}
                label={t('bulkActions')}
                startContent={
                  <HStack gap={1} wrap="wrap" vAlign="center">
                    {!allMatching && paging.total > selectedKeys.size ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        label={t('selectAllMatching', {count: paging.total})}
                        onClick={() => setAllMatching(true)}
                      />
                    ) : null}
                    {mayApprove ? (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          label={t('approve')}
                          isLoading={pending && confirming === null}
                          isDisabled={pending}
                          onClick={() => runStatus('PUBLISHED')}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          label={t('unpublish')}
                          isDisabled={pending}
                          onClick={() => setConfirming('DRAFT')}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          label={t('archive')}
                          isDisabled={pending}
                          onClick={() => setConfirming('ARCHIVED')}
                        />
                      </>
                    ) : null}
                  </HStack>
                }
              />
            ) : null}

            <Stack className={styles.tableScroll} aria-busy={isNavigating || undefined}>
              <Table
                data={questions}
                columns={columns}
                idKey="id"
                density="compact"
                hasHover
                textOverflow="wrap"
                rowCount={paging.total}
                rowIndexStart={(paging.page - 1) * paging.pageSize + 1}
                plugins={{selection: selectionPlugin}}
                emptyState={<EmptyState isCompact title={t('noneMatch')} />}
              />
            </Stack>

            {paging.total > paging.pageSize ? (
              <HStack hAlign="center" padding={3}>
                <Pagination
                  page={paging.page}
                  onChange={goToPage}
                  totalItems={paging.total}
                  pageSize={paging.pageSize}
                  isDisabled={isNavigating}
                  label={t('pagination')}
                />
              </HStack>
            ) : null}
          </VStack>
        </Card>
      </CourseContent>

      {editor && !isWide ? (
        <Drawer
          isOpen
          onOpenChange={(isOpen) => {
            if (!isOpen) closeEditor();
          }}
          label={editorLabel}
          width={440}
          padding={4}
          purpose="form"
        >
          {editor}
        </Drawer>
      ) : null}

      {/* Both take questions away from students, so both ask first. */}
      <AlertDialog
        isOpen={confirming !== null}
        onOpenChange={(next) => (next ? undefined : setConfirming(null))}
        title={confirming ? t(`confirmStatus.${confirming}.title`, {count: selectedCount}) : ''}
        description={confirming ? t(`confirmStatus.${confirming}.body`) : ''}
        actionLabel={confirming ? t(`confirmStatus.${confirming}.action`) : ''}
        actionVariant={confirming === 'ARCHIVED' ? 'destructive' : 'primary'}
        isActionLoading={pending}
        onAction={() => confirming && runStatus(confirming)}
      />

      <AlertDialog
        isOpen={discard !== null}
        onOpenChange={(next) => (next ? undefined : setDiscard(null))}
        title={t('discardTitle')}
        description={t('discardBody')}
        actionLabel={t('discardAction')}
        cancelLabel={t('keepEditing')}
        onAction={() => {
          const action = discard;
          setDiscard(null);
          setDirty(false);
          action?.();
        }}
      />

      <ImportDialog isOpen={isImportOpen} onClose={() => setImportOpen(false)} />
    </PageFrame>
  );
}

// ---------------------------------------------------------------------------
// Coverage
// ---------------------------------------------------------------------------

const COVERAGE_OPEN_KEY = 'questions.coverageOpen';

/**
 * What a paper could be built from, per chapter and section. Folded away once
 * every chapter clears the threshold — then it is a reference, not the first
 * thing on the page — and open while any is short. A teacher's own choice is
 * remembered on this computer.
 */
function CoverageSection({rows}: {rows: CoverageRowView[]}) {
  const t = useTranslations('questions');
  const short = rows.filter((row) => row.percent < LOW_COVERAGE).length;
  const [isOpen, setOpen] = useState(short > 0);

  useEffect(() => {
    const saved = window.localStorage.getItem(COVERAGE_OPEN_KEY);
    if (saved === 'true' || saved === 'false') setOpen(saved === 'true');
  }, []);

  if (rows.length === 0) return null;

  const columns = [
    {
      key: 'chapterName',
      header: t('columnChapter'),
      width: proportional(1),
      renderCell: (row: CoverageRowView) => (
        <Text>
          {row.chapterNumber} {row.chapterName}
        </Text>
      ),
    },
    {
      key: 'cells',
      header: t('columnSections'),
      width: pixel(380),
      renderCell: (row: CoverageRowView) => (
        <HStack gap={1} wrap="wrap">
          {row.cells
            .filter((cell) => cell.need > 0)
            .map((cell) => (
              <Badge
                key={cell.section}
                variant={cell.have < cell.need ? 'red' : 'neutral'}
                label={t('cellLabel', {section: cell.section, have: cell.have, need: cell.need})}
              />
            ))}
        </HStack>
      ),
    },
    {
      key: 'percent',
      header: t('columnApproved'),
      width: pixel(130),
      renderCell: (row: CoverageRowView) =>
        row.percent < LOW_COVERAGE ? (
          <Badge variant="red" label={t('percentOf', {percent: row.percent})} />
        ) : (
          <Text color="secondary">{t('percentOf', {percent: row.percent})}</Text>
        ),
    },
    {
      key: 'pending',
      header: t('columnPending'),
      width: pixel(110),
      renderCell: (row: CoverageRowView) => <Text color="secondary">{row.pending}</Text>,
    },
  ];

  return (
    <Card padding={4}>
      <Collapsible
        isOpen={isOpen}
        onOpenChange={(next) => {
          setOpen(next);
          window.localStorage.setItem(COVERAGE_OPEN_KEY, String(next));
        }}
        trigger={
          <VStack as="span" gap={0}>
            <Text weight="semibold">{t('coverageTitle')}</Text>
            <Text type="supporting" color="secondary">
              {short > 0
                ? t('coverageShort', {count: short, threshold: LOW_COVERAGE})
                : t('coverageAllGood', {threshold: LOW_COVERAGE})}
            </Text>
          </VStack>
        }
      >
        <VStack gap={3}>
          <HStack gap={1} vAlign="center">
            <Text type="supporting" color="secondary">
              {t('coverageSubtitle')}
            </Text>
            <InfoTip content={t('cellLegend')} label={t('cellLegendLabel')} />
          </HStack>
          <Stack className={styles.tableScroll}>
            <Table data={rows} columns={columns} idKey="chapterId" density="compact" hasHover />
          </Stack>
        </VStack>
      </Collapsible>
    </Card>
  );
}
