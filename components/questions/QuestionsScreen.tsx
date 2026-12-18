'use client';

import {useMemo, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Divider} from '@astryxdesign/core/Divider';
import {Drawer} from '@astryxdesign/core/Drawer';
import {LayoutPanel} from '@astryxdesign/core/Layout';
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
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {
  type QuestionActionState,
  loadQuestionAction,
  setQuestionStatusAction,
} from '@/app/f/questions/actions';
import {QUESTION_TYPES} from '@/lib/questions/definition';
import {ImportDialog, ImportPanel} from './ImportPanel';
import {QuestionEditor} from './QuestionEditor';
import styles from './QuestionsScreen.module.css';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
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
 * The structural filters go through the URL, because the query runs in the
 * database and because "chapter 3, Q4, still draft" is a thing one teacher
 * sends another. Only the text box filters in the browser, over the rows this
 * page already holds.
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
}

export function QuestionsScreen({
  questions,
  coverage,
  options,
  selected,
  importJob,
  pageSize,
  context,
}: {
  questions: QuestionRowView[];
  coverage: CoverageRowView[];
  options: FilterOptions;
  selected: SelectedFilters;
  importJob: ImportView | null;
  pageSize: number;
  /** Which subject's bank this is (M10A §2.1). */
  context: StructureContext | null;
}) {
  const t = useTranslations('questions');
  const router = useRouter();

  const [search, setSearch] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [isImportOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<{detail: QuestionDetailView | null} | null>(null);
  const [state, setState] = useState<QuestionActionState>(EMPTY);
  const [pending, startTransition] = useTransition();
  // Wide enough for the editor beside the table (the panel and the table's
  // own minimum); below this it opens in a drawer.
  const isWide = useMediaQuery('(min-width: 1200px)');

  /** Rewrites one search parameter and reloads, keeping the rest. */
  const setFilter = (key: keyof SelectedFilters, value: string | null): void => {
    const params = new URLSearchParams();
    const next = {...selected, [key]: value};
    // Changing the stream makes a chapter or concept from another stream
    // meaningless, so they go rather than silently filtering to nothing.
    if (key === 'stream') {
      next.chapter = null;
      next.concept = null;
    }
    if (key === 'chapter') next.concept = null;

    for (const [name, entry] of Object.entries(next)) {
      // The course is the shared tabs' parameter (D-122).
      if (entry) params.set(name === 'stream' ? 'course' : name, entry);
    }
    startTransition(() => router.push(`/f/questions?${params.toString()}`));
  };

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (term === '') return questions;
    return questions.filter((question) =>
      `${question.body} ${question.conceptCode} ${question.conceptName}`
        .toLowerCase()
        .includes(term),
    );
  }, [questions, search]);

  const {selectionConfig, selectionState} = useTableSelectionState({
    data: visible,
    idKey: 'id',
    selectedKeys,
    setSelectedKeys,
  });
  const selectionPlugin = useTableSelection({
    ...selectionConfig,
    getRowLabel: (question: QuestionRowView) => question.body.slice(0, 60),
  });

  const runStatus = (status: StatusCode): void => {
    const formData = new FormData();
    for (const id of selectedKeys) formData.append('id', id);
    formData.append('status', status);

    startTransition(async () => {
      const result = await setQuestionStatusAction(EMPTY, formData);
      setState(result);
      if (result.ok) setSelectedKeys(new Set());
      router.refresh();
    });
  };

  const openEditor = (id: string | null): void => {
    if (id === null) {
      setEditing({detail: null});
      return;
    }
    const formData = new FormData();
    formData.append('id', id);

    startTransition(async () => {
      const result = await loadQuestionAction(EMPTY, formData);
      setState(result);
      if (result.ok && result.detail) setEditing({detail: result.detail});
    });
  };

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
        renderCell: (question: QuestionRowView) => (
          <Stack gap={0}>
            <Text>{question.body}</Text>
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
        renderCell: (question: QuestionRowView) => <Text>{question.marks}</Text>,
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
        key: 'status',
        header: t('columnStatus'),
        width: pixel(108),
        renderCell: (question: QuestionRowView) => (
          <Badge variant={STATUS_VARIANT[question.status]} label={t(`status.${question.status}`)} />
        ),
      },
      {
        key: 'actions',
        header: '',
        width: pixel(76),
        renderCell: (question: QuestionRowView) => (
          <Button
            variant="ghost"
            size="sm"
            label={t('edit')}
            isDisabled={pending}
            onClick={() => openEditor(question.id)}
          />
        ),
      },
    ],
    [t, pending],
  );

  const courses = options.streams.map((course) => ({id: course.id, label: course.name}));

  const editor = editing ? (
    <QuestionEditor
      detail={editing.detail}
      options={options}
      defaultConceptId={
        selected.concept ?? conceptsForChapter[0]?.id ?? options.concepts[0]?.id ?? ''
      }
      onClose={() => setEditing(null)}
    />
  ) : null;
  const editorLabel = editing?.detail ? t('editTitle') : t('newTitle');

  return (
    <PageFrame
      title={t('title')}
      subtitle={
        questions.length >= pageSize
          ? t('subtitleCapped', {count: pageSize})
          : t('subtitle', {count: questions.length})
      }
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
          <Button
            variant="secondary"
            label={t('newQuestion')}
            isDisabled={options.concepts.length === 0}
            onClick={() => openEditor(null)}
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
        {state.ok === false && state.message ? (
          <Banner status="error" collapsible={false} title={state.message} />
        ) : null}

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
                onChange={setSearch}
                size="sm"
                width={200}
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
                label={t('filterStatus')}
                isLabelHidden
                variant="secondary"
                size="sm"
                hasClear
                placeholder={t('filterStatus')}
                value={selected.status}
                onChange={(value) => setFilter('status', value)}
                options={(
                  ['DRAFT', 'IN_REVIEW', 'PUBLISHED', 'RESERVED', 'ARCHIVED'] as StatusCode[]
                ).map((value) => ({value, label: t(`status.${value}`)}))}
              />
            </HStack>

            <Divider />

            {selectionState.hasSelection ? (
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
                      label={t('approve')}
                      isDisabled={pending}
                      onClick={() => runStatus('PUBLISHED')}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      label={t('unpublish')}
                      isDisabled={pending}
                      onClick={() => runStatus('DRAFT')}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      label={t('archive')}
                      isDisabled={pending}
                      onClick={() => runStatus('ARCHIVED')}
                    />
                  </HStack>
                }
              />
            ) : null}

            <Stack className={styles.tableScroll}>
              <Table
                data={visible}
                columns={columns}
                idKey="id"
                density="compact"
                hasHover
                textOverflow="wrap"
                plugins={{selection: selectionPlugin}}
                emptyState={<Text color="secondary">{t('noneMatch')}</Text>}
              />
            </Stack>
          </VStack>
        </Card>
      </CourseContent>

      {editor && !isWide ? (
        <Drawer
          isOpen
          onOpenChange={(isOpen) => {
            if (!isOpen) setEditing(null);
          }}
          label={editorLabel}
          width={440}
          padding={4}
          purpose="form"
        >
          {editor}
        </Drawer>
      ) : null}

      <ImportDialog isOpen={isImportOpen} onClose={() => setImportOpen(false)} />
    </PageFrame>
  );
}

const STATUS_VARIANT: Record<StatusCode, 'green' | 'yellow' | 'blue' | 'purple' | 'neutral'> = {
  PUBLISHED: 'green',
  IN_REVIEW: 'blue',
  DRAFT: 'yellow',
  // Held back for a live exam, so not green: it is approved but students
  // cannot meet it yet (D-62).
  RESERVED: 'purple',
  ARCHIVED: 'neutral',
};

// ---------------------------------------------------------------------------
// Coverage
// ---------------------------------------------------------------------------

/** Spec §12.3: a chapter under 60 % is called out. */
const LOW_COVERAGE = 60;

function CoverageSection({rows}: {rows: CoverageRowView[]}) {
  const t = useTranslations('questions');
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
      width: pixel(330),
      renderCell: (row: CoverageRowView) => (
        <HStack gap={1} wrap="wrap">
          {row.cells
            .filter((cell) => cell.need > 0)
            .map((cell) => (
              <Badge
                key={cell.section}
                variant={cell.have < cell.need ? 'error' : 'neutral'}
                label={`${cell.section} ${cell.have}/${cell.need}`}
              />
            ))}
        </HStack>
      ),
    },
    {
      key: 'percent',
      header: t('columnApproved'),
      width: pixel(130),
      renderCell: (row: CoverageRowView) => (
        <Text color={row.percent < LOW_COVERAGE ? 'accent' : 'secondary'}>
          {t('percentOf', {percent: row.percent})}
        </Text>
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
    <PageSection title={t('coverageTitle')} description={t('coverageSubtitle')}>
      <Card padding={0}>
        <Stack className={styles.tableScroll}>
          <Table data={rows} columns={columns} idKey="chapterId" density="compact" hasHover />
        </Stack>
      </Card>
    </PageSection>
  );
}
