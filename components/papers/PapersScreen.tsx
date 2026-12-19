'use client';

import {useState, useTransition} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Heading} from '@astryxdesign/core/Heading';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, Stack, StackItem} from '@astryxdesign/core/Stack';
import {Switch} from '@astryxdesign/core/Switch';
import {Table, pixel, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {FileText} from 'lucide-react';
import {duplicateBuiltPaperAction} from '@/app/f/papers/build/actions';
import {
  type PaperActionState,
  createUploadedPaperAction,
  deletePaperAction,
  setPaperPublishedAction,
  updatePaperDetailsAction,
} from '@/app/f/papers/actions';
import {PageFrame} from '@/components/layout/PageFrame';
import {
  CourseContent,
  CourseTabs,
  hasCourseTabs,
  type CourseOption,
} from '@/components/shell/CourseSwitcher';
import {ContextBar, type StructureContext} from '@/components/structure/ContextBar';
import {PUB_STATUS_TONE} from '@/lib/ui/status-tone';
import styles from './Papers.module.css';

/**
 * Papers (D-126): a course's model papers, PYQs and live exam papers.
 *
 * Build a paper opens the paper builder (`/f/papers/build`) for a model
 * paper or a live exam paper; a built Draft nobody has sat opens there again
 * with Edit, and one that can no longer change offers Duplicate to edit. A
 * live exam paper's "Published" reads Ready: it is offered in Create live
 * exam, never shown to students.
 *
 * One table, one upload. The table is the list a teacher manages — type,
 * length, marks, whether students can see it, how often it was sat — with
 * Preview in sight on each row and the rest (publish or unpublish, edit
 * details, delete) behind an Astryx MoreMenu. Unpublishing asks first, since
 * it takes the paper away from students. The upload is two steps,
 * like the question bank's: check the file against the blueprint, then
 * create. Nothing becomes a paper until it fits.
 */

export type PaperRowView = {
  id: string;
  title: string;
  kind: Kind | 'LIVE';
  pyqYear: string | null;
  durationMin: number | null;
  totalMarks: number;
  status: 'DRAFT' | 'PUBLISHED';
  attempts: number;
  questions: number;
  hasPdf: boolean;
  createdAt: string;
  built: boolean;
  lock: 'published' | 'used' | null;
  liveExams: number;
};

type SectionCheckView = {
  section: string;
  expected: number;
  found: number;
  expectedMarks: number;
  problems: string[];
};

type RowProblemView = {
  sheetName: string;
  rowNumber: number;
  problems: string[];
};

interface ReviewView {
  id: string;
  valid: boolean;
  items: number;
  totalMarks: number;
  sections: SectionCheckView[];
  errors: RowProblemView[];
}

type Kind = 'MODEL' | 'PYQ';

export function PapersScreen({
  courses,
  courseId,
  context,
  defaultDuration,
  papers,
}: {
  courses: CourseOption[];
  courseId: string;
  context: StructureContext | null;
  defaultDuration: number;
  papers: PaperRowView[];
}) {
  const t = useTranslations('papers');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState<PaperRowView | null>(null);
  const [deleting, setDeleting] = useState<PaperRowView | null>(null);
  const [unpublishing, setUnpublishing] = useState<PaperRowView | null>(null);
  const [building, setBuilding] = useState(false);
  const showToast = useToast();
  const errorText = usePaperError();

  /** Runs one change and says how it went in a toast. */
  const act = (work: () => Promise<PaperActionState>, done: string, after?: () => void) =>
    startTransition(async () => {
      let result: PaperActionState;
      try {
        result = await work();
      } catch {
        result = {ok: false, error: 'failed'};
      }
      showToast(result.ok ? {body: done} : {body: errorText(result), type: 'error'});
      after?.();
      router.refresh();
    });

  const columns = [
    {
      key: 'title',
      header: t('columnTitle'),
      width: proportional(1),
      renderCell: (paper: PaperRowView) => (
        <Stack gap={0}>
          <Text weight="semibold">{paper.title}</Text>
          <Text type="supporting" color="secondary">
            {t('questionCount', {count: paper.questions})}
            {paper.hasPdf ? ` · ${t('hasPdf')}` : ''}
          </Text>
        </Stack>
      ),
    },
    {
      key: 'kind',
      header: t('columnType'),
      width: pixel(130),
      renderCell: (paper: PaperRowView) => <KindBadge paper={paper} />,
    },
    {
      key: 'durationMin',
      header: t('columnDuration'),
      width: pixel(100),
      renderCell: (paper: PaperRowView) => (
        <Text hasTabularNumbers>{durationText(paper.durationMin, t)}</Text>
      ),
    },
    {
      key: 'totalMarks',
      header: t('columnMarks'),
      width: pixel(80),
      renderCell: (paper: PaperRowView) => <Text hasTabularNumbers>{paper.totalMarks}</Text>,
    },
    {
      key: 'status',
      header: t('columnStatus'),
      width: pixel(110),
      renderCell: (paper: PaperRowView) => (
        <Badge variant={PUB_STATUS_TONE[paper.status]} label={statusLabel(paper, t)} />
      ),
    },
    {
      key: 'attempts',
      header: t('columnAttempts'),
      width: pixel(90),
      renderCell: (paper: PaperRowView) => <Text hasTabularNumbers>{paper.attempts}</Text>,
    },
    {
      key: 'actions',
      header: t('columnActions'),
      width: pixel(150),
      renderCell: (paper: PaperRowView) => {
        const live = paper.kind === 'LIVE';
        // A built Draft nobody has sat opens in the builder; anything else
        // is previewed, and a built one can be copied to change it.
        const editable = paper.built && paper.lock === null;
        const deleteBlock =
          paper.attempts > 0
            ? t('deleteBlocked')
            : paper.liveExams > 0
              ? t('deleteBlockedLive')
              : null;
        return (
          <HStack gap={1} vAlign="center">
            <Button
              as={Link}
              href={editable ? `/f/papers/${paper.id}/build` : `/f/papers/${paper.id}`}
              variant="secondary"
              size="sm"
              label={editable ? t('edit') : t('preview')}
            />
            <MoreMenu
              label={t('rowActions', {title: paper.title})}
              size="sm"
              alignment="end"
              isDisabled={pending}
              items={[
                ...(editable ? [{label: t('preview'), href: `/f/papers/${paper.id}`}] : []),
                paper.status === 'PUBLISHED'
                  ? {
                      label: live ? t('backToDraft') : t('unpublish'),
                      // A live exam is built on it: it stays ready.
                      isDisabled: live && paper.liveExams > 0,
                      description: live && paper.liveExams > 0 ? t('deleteBlockedLive') : undefined,
                      onClick: () => setUnpublishing(paper),
                    }
                  : {
                      label: live ? t('markReady') : t('publish'),
                      onClick: () =>
                        act(
                          () => setPaperPublishedAction(paper.id, true),
                          live
                            ? t('ready', {title: paper.title})
                            : t('published', {title: paper.title}),
                        ),
                    },
                ...(paper.built && !editable
                  ? [
                      {
                        label: t('duplicate'),
                        onClick: () =>
                          startTransition(async () => {
                            let result: Awaited<ReturnType<typeof duplicateBuiltPaperAction>>;
                            try {
                              result = await duplicateBuiltPaperAction(
                                paper.id,
                                t('copyOf', {title: paper.title}),
                              );
                            } catch {
                              result = {ok: false, error: 'failed'};
                            }
                            if (result.ok) {
                              showToast({body: t('duplicated', {title: paper.title})});
                              router.push(`/f/papers/${result.paperId}/build`);
                            } else {
                              showToast({body: errorText(result), type: 'error'});
                            }
                          }),
                      },
                    ]
                  : []),
                {label: t('editDetails'), onClick: () => setEditing(paper)},
                {type: 'divider' as const},
                {
                  label: t('delete'),
                  variant: 'destructive' as const,
                  isDisabled: deleteBlock !== null,
                  // Why it is off, said where the teacher is looking.
                  description: deleteBlock ?? undefined,
                  onClick: () => setDeleting(paper),
                },
              ]}
            />
          </HStack>
        );
      },
    },
  ];

  return (
    <PageFrame
      title={t('title')}
      subtitle={t('subtitle')}
      before={context ? <ContextBar context={context} /> : undefined}
      width="wide"
      actions={
        <>
          <Button variant="secondary" href="/api/templates/papers" label={t('downloadTemplate')} />
          <Button
            variant="secondary"
            label={t('build')}
            isDisabled={!courseId}
            onClick={() => setBuilding(true)}
          />
          <Button
            variant="primary"
            label={t('upload')}
            isDisabled={!courseId}
            onClick={() => setUploading(true)}
          />
        </>
      }
      tabs={hasCourseTabs(courses) ? <CourseTabs courses={courses} /> : undefined}
    >
      <CourseContent>
        <Stack gap={4}>
          {papers.length === 0 ? (
            <EmptyState
              icon={<FileText size={32} aria-hidden="true" />}
              title={t('emptyTitle')}
              description={t('emptyBody')}
            />
          ) : (
            <Card padding={0}>
              <Stack className={styles.tableScroll}>
                <Table
                  data={papers}
                  columns={columns}
                  idKey="id"
                  density="compact"
                  hasHover
                  textOverflow="wrap"
                />
              </Stack>
            </Card>
          )}
        </Stack>
      </CourseContent>

      {uploading ? (
        <UploadDialog
          courseId={courseId}
          defaultDuration={defaultDuration}
          onClose={() => setUploading(false)}
          onCreated={(title) => {
            setUploading(false);
            showToast({body: t('created', {title})});
            router.refresh();
          }}
        />
      ) : null}

      {building ? (
        <BuildDialog
          onClose={() => setBuilding(false)}
          onStart={(kind) => router.push(`/f/papers/build?course=${courseId}&kind=${kind}`)}
        />
      ) : null}

      {editing ? (
        <EditDialog
          paper={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            showToast({body: t('saved')});
            router.refresh();
          }}
        />
      ) : null}

      {/* It takes the paper away from students, so it asks first. */}
      <AlertDialog
        isOpen={unpublishing !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setUnpublishing(null);
        }}
        title={
          unpublishing?.kind === 'LIVE'
            ? t('backToDraftTitle', {title: unpublishing.title})
            : t('unpublishTitle', {title: unpublishing?.title ?? ''})
        }
        description={
          unpublishing?.kind === 'LIVE'
            ? t('backToDraftBody')
            : (unpublishing?.attempts ?? 0) > 0
              ? t('unpublishBodySat', {count: unpublishing?.attempts ?? 0})
              : t('unpublishBody')
        }
        actionLabel={unpublishing?.kind === 'LIVE' ? t('backToDraft') : t('unpublish')}
        actionVariant="primary"
        cancelLabel={t('cancel')}
        isActionLoading={pending}
        onAction={() => {
          const paper = unpublishing;
          if (!paper) return;
          act(
            () => setPaperPublishedAction(paper.id, false),
            paper.kind === 'LIVE'
              ? t('draftAgain', {title: paper.title})
              : t('unpublished', {title: paper.title}),
            () => setUnpublishing(null),
          );
        }}
      />

      <AlertDialog
        isOpen={deleting !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setDeleting(null);
        }}
        title={t('deleteTitle', {title: deleting?.title ?? ''})}
        description={t('deleteBody')}
        actionLabel={t('delete')}
        cancelLabel={t('cancel')}
        isActionLoading={pending}
        onAction={() => {
          const paper = deleting;
          if (!paper) return;
          setDeleting(null);
          act(() => deletePaperAction(paper.id), t('deleted', {title: paper.title}));
        }}
      />
    </PageFrame>
  );
}

/** "Model paper", or "PYQ 2023" — the badge students see, the same words (D-126). */
export function KindBadge({paper}: {paper: {kind: Kind | 'LIVE'; pyqYear: string | null}}) {
  const t = useTranslations('papers');
  if (paper.kind === 'MODEL') return <Badge variant="purple" label={t('kind.MODEL')} />;
  // Never in front of students: it is the teacher's, for the hall.
  if (paper.kind === 'LIVE') return <Badge variant="orange" label={t('kind.LIVE')} />;
  const year = paper.pyqYear?.match(/\b(19|20)\d{2}\b/)?.[0] ?? paper.pyqYear;
  return <Badge variant="blue" label={year ? t('kind.PYQyear', {year}) : t('kind.PYQ')} />;
}

/** Draft, Published — or Ready, for a live exam paper students never see. */
export function statusLabel(
  paper: {kind: Kind | 'LIVE'; status: 'DRAFT' | 'PUBLISHED'},
  t: ReturnType<typeof useTranslations<'papers'>>,
): string {
  if (paper.kind === 'LIVE' && paper.status === 'PUBLISHED') return t('status.READY');
  return t(`status.${paper.status}`);
}

function durationText(
  minutes: number | null,
  t: ReturnType<typeof useTranslations<'papers'>>,
): string {
  if (minutes === null) return '—';
  if (minutes < 60) return t('minutes', {minutes});
  return t('hours', {
    hours: Math.floor(minutes / 60),
    minutes: String(minutes % 60).padStart(2, '0'),
  });
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

/** Which paper to build. A PYQ is not offered: it is transcribed, so uploaded. */
function BuildDialog({
  onClose,
  onStart,
}: {
  onClose: () => void;
  onStart: (kind: 'MODEL' | 'LIVE') => void;
}) {
  const t = useTranslations('papers');
  const [kind, setKind] = useState<'MODEL' | 'LIVE'>('MODEL');
  const [starting, setStarting] = useState(false);

  return (
    <Dialog
      isOpen
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      purpose="form"
      width={560}
    >
      <Stack gap={4} data-testid="paper-build">
        <Heading level={3}>{t('buildTitle')}</Heading>
        <Text color="secondary">{t('buildIntro')}</Text>
        <RadioList
          label={t('fieldType')}
          value={kind}
          onChange={(value) => setKind(value === 'LIVE' ? 'LIVE' : 'MODEL')}
        >
          <RadioListItem
            value="MODEL"
            label={t('kind.MODEL')}
            description={t('buildKindModelHint')}
          />
          <RadioListItem value="LIVE" label={t('kind.LIVE')} description={t('buildKindLiveHint')} />
        </RadioList>
        <Text type="supporting" color="secondary">
          {t('buildPyqNote')}
        </Text>
        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button variant="secondary" label={t('cancel')} onClick={onClose} />
          <Button
            variant="primary"
            label={t('buildStart')}
            isLoading={starting}
            onClick={() => {
              setStarting(true);
              onStart(kind);
            }}
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Upload
// ---------------------------------------------------------------------------

function UploadDialog({
  courseId,
  defaultDuration,
  onClose,
  onCreated,
}: {
  courseId: string;
  defaultDuration: number;
  onClose: () => void;
  onCreated: (title: string) => void;
}) {
  const t = useTranslations('papers');
  const [kind, setKind] = useState<Kind>('MODEL');
  const [title, setTitle] = useState('');
  const [year, setYear] = useState('');
  const [duration, setDuration] = useState<number | null>(defaultDuration);
  const [file, setFile] = useState<File | null>(null);
  const [pdf, setPdf] = useState<File | null>(null);
  const [inPractice, setInPractice] = useState(true);
  const [problems, setProblems] = useState<string[]>([]);
  const [review, setReview] = useState<ReviewView | null>(null);
  const [pending, startTransition] = useTransition();
  const errorText = usePaperError();

  const check = () =>
    startTransition(async () => {
      setProblems([]);
      const body = new FormData();
      body.set('courseId', courseId);
      body.set('kind', kind);
      body.set('title', title);
      body.set('year', year);
      body.set('duration', String(duration ?? ''));
      if (file) body.set('file', file);
      if (pdf) body.set('pdf', pdf);
      // The network, or an error page instead of JSON, must say so rather
      // than leave the dialog silently where it was.
      try {
        const response = await fetch('/api/papers/import', {method: 'POST', body});
        const result = (await response.json()) as
          ({ok: true} & ReviewView) | {ok: false; problems?: string[]; message?: string};
        if (!result.ok) {
          setProblems(result.problems ?? [result.message ?? t('failed')]);
          return;
        }
        setReview(result);
      } catch {
        setProblems([t('networkFailed')]);
      }
    });

  const create = () =>
    startTransition(async () => {
      if (!review) return;
      let result: PaperActionState;
      try {
        result = await createUploadedPaperAction(review.id, inPractice);
      } catch {
        result = {ok: false, error: 'failed'};
      }
      if (result.ok) onCreated(title);
      else setProblems([errorText(result)]);
    });

  return (
    <Dialog
      isOpen
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      purpose="form"
      width={680}
    >
      <Stack gap={4} data-testid="paper-upload">
        <Heading level={3}>{review ? t('reviewTitle', {title}) : t('uploadTitle')}</Heading>

        {!review ? (
          <>
            <SegmentedControl
              label={t('fieldType')}
              value={kind}
              onChange={(value) => setKind(value as Kind)}
            >
              <SegmentedControlItem value="MODEL" label={t('kind.MODEL')} />
              <SegmentedControlItem value="PYQ" label={t('kind.PYQ')} />
            </SegmentedControl>
            <HStack gap={3} wrap="wrap">
              <StackItem size="fill">
                <TextInput label={t('fieldTitle')} value={title} onChange={setTitle} width="100%" />
              </StackItem>
              {kind === 'PYQ' ? (
                <TextInput
                  label={t('fieldYear')}
                  placeholder={t('fieldYearPlaceholder')}
                  value={year}
                  onChange={setYear}
                  width={160}
                />
              ) : null}
              <NumberInput
                label={t('fieldDuration')}
                value={duration}
                onChange={setDuration}
                min={10}
                max={300}
                step={5}
                isIntegerOnly
                width={140}
              />
            </HStack>
            <FileInput
              label={t('fieldFile')}
              description={t('fieldFileHint')}
              accept=".xlsx"
              value={file}
              onChange={(files) => setFile(Array.isArray(files) ? (files[0] ?? null) : files)}
              isRequired
            />
            <FileInput
              label={t('fieldPdf')}
              description={t('fieldPdfHint')}
              accept=".pdf"
              value={pdf}
              onChange={(files) => setPdf(Array.isArray(files) ? (files[0] ?? null) : files)}
              isOptional
            />
            <Text type="supporting" color="secondary">
              {t('marksNote')}
            </Text>
          </>
        ) : (
          <Review review={review} />
        )}

        {review?.valid ? (
          <Switch
            label={t('inPractice')}
            description={t('inPracticeHint')}
            value={inPractice}
            onChange={(checked) => setInPractice(checked)}
          />
        ) : null}

        {problems.length > 0 ? (
          <Banner status="error" collapsible={false} title={problems[0]!}>
            {problems.length > 1 ? (
              <Stack gap={1}>
                {problems.slice(1).map((problem) => (
                  <Text key={problem}>{problem}</Text>
                ))}
              </Stack>
            ) : undefined}
          </Banner>
        ) : null}

        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button
            variant="secondary"
            label={review ? t('back') : t('cancel')}
            onClick={() => (review ? setReview(null) : onClose())}
          />
          {review ? (
            <Button
              variant="primary"
              label={t('create')}
              isDisabled={!review.valid || pending}
              isLoading={pending}
              onClick={create}
            />
          ) : (
            <Button
              variant="primary"
              label={t('check')}
              isDisabled={!file || title.trim() === '' || duration === null || pending}
              isLoading={pending}
              onClick={check}
            />
          )}
        </HStack>
      </Stack>
    </Dialog>
  );
}

/** What the check found: each section against the blueprint, then the rows. */
function Review({review}: {review: ReviewView}) {
  const t = useTranslations('papers');
  const sectionColumns = [
    {key: 'section', header: t('columnSection'), width: pixel(90)},
    {
      key: 'found',
      header: t('columnQuestions'),
      width: pixel(130),
      renderCell: (row: SectionCheckView) => (
        <Text hasTabularNumbers>{t('foundOf', {found: row.found, expected: row.expected})}</Text>
      ),
    },
    {
      key: 'expectedMarks',
      header: t('columnMarks'),
      width: pixel(80),
      renderCell: (row: SectionCheckView) => <Text hasTabularNumbers>{row.expectedMarks}</Text>,
    },
    {
      key: 'problems',
      header: t('columnCheck'),
      width: proportional(1),
      renderCell: (row: SectionCheckView) =>
        row.problems.length === 0 ? (
          <Badge variant="green" label={t('sectionOk')} />
        ) : (
          <Text>{row.problems.join(' · ')}</Text>
        ),
    },
  ];
  const rowProblems = review.errors.flatMap((error) =>
    error.problems.map((problem, index) => ({
      key: `${error.sheetName}-${error.rowNumber}-${index}`,
      sheetName: error.sheetName,
      rowNumber: error.rowNumber,
      problem,
    })),
  );

  return (
    <Stack gap={3} data-testid="paper-review">
      {review.valid ? (
        <Banner
          status="success"
          collapsible={false}
          title={t('readyTitle', {count: review.items, marks: review.totalMarks})}
        />
      ) : (
        <Banner status="error" collapsible={false} title={t('notReadyTitle')} />
      )}
      <Table data={review.sections} columns={sectionColumns} idKey="section" density="compact" />
      {rowProblems.length > 0 ? (
        <Table
          data={rowProblems}
          idKey="key"
          density="compact"
          columns={[
            {key: 'sheetName', header: t('columnSheet'), width: pixel(110)},
            {key: 'rowNumber', header: t('columnRow'), width: pixel(60)},
            {key: 'problem', header: t('columnProblem'), width: proportional(1)},
          ]}
        />
      ) : null}
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Edit details
// ---------------------------------------------------------------------------

function EditDialog({
  paper,
  onClose,
  onSaved,
}: {
  paper: PaperRowView;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations('papers');
  // A live paper and a built one keep their kind (the server holds to it).
  const fixedKind = paper.kind === 'LIVE' || paper.built;
  const [kind, setKind] = useState<Kind>(paper.kind === 'PYQ' ? 'PYQ' : 'MODEL');
  const [title, setTitle] = useState(paper.title);
  const [year, setYear] = useState(paper.pyqYear ?? '');
  const [duration, setDuration] = useState<number | null>(paper.durationMin);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const errorText = usePaperError();

  const save = () =>
    startTransition(async () => {
      let result: PaperActionState;
      try {
        result = await updatePaperDetailsAction(paper.id, {
          title,
          kind,
          pyqYear: kind === 'PYQ' ? year : null,
          durationMin: duration ?? 0,
        });
      } catch {
        result = {ok: false, error: 'failed'};
      }
      if (result.ok) onSaved();
      else setProblem(errorText(result));
    });

  return (
    <Dialog
      isOpen
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      purpose="form"
      width={520}
    >
      <Stack gap={4}>
        <Heading level={3}>{t('editTitle')}</Heading>
        {fixedKind ? null : (
          <SegmentedControl
            label={t('fieldType')}
            value={kind}
            onChange={(value) => setKind(value as Kind)}
          >
            <SegmentedControlItem value="MODEL" label={t('kind.MODEL')} />
            <SegmentedControlItem value="PYQ" label={t('kind.PYQ')} />
          </SegmentedControl>
        )}
        <TextInput label={t('fieldTitle')} value={title} onChange={setTitle} width="100%" />
        <HStack gap={3} wrap="wrap">
          {kind === 'PYQ' ? (
            <TextInput label={t('fieldYear')} value={year} onChange={setYear} width={160} />
          ) : null}
          <NumberInput
            label={t('fieldDuration')}
            value={duration}
            onChange={setDuration}
            min={10}
            max={300}
            step={5}
            isIntegerOnly
            width={140}
          />
        </HStack>
        {problem ? <Banner status="error" collapsible={false} title={problem} /> : null}
        <HStack gap={2} hAlign="end">
          <Button variant="secondary" label={t('cancel')} onClick={onClose} />
          <Button
            variant="primary"
            label={t('save')}
            isLoading={pending}
            isDisabled={pending || title.trim() === '' || duration === null}
            onClick={save}
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}

/** A refused paper action, in the teacher's language (`papers.error.*`). */
function usePaperError(): (state: PaperActionState) => string {
  const t = useTranslations('papers');
  return (state: PaperActionState) =>
    state.error ? t(`error.${state.error}`, state.values ?? {}) : t('error.failed');
}
