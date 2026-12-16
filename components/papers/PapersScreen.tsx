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
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Switch} from '@astryxdesign/core/Switch';
import {Table, pixel, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {FileText} from 'lucide-react';
import {
  createUploadedPaperAction,
  deletePaperAction,
  setPaperPublishedAction,
  updatePaperDetailsAction,
} from '@/app/f/papers/actions';
import {CourseContent, CourseTabs, type CourseOption} from '@/components/shell/CourseSwitcher';
import {ContextBar, type StructureContext} from '@/components/structure/ContextBar';
import styles from './Papers.module.css';

/**
 * Papers (D-126): a course's model papers and PYQs.
 *
 * One table, one upload. The table is the list a teacher manages — type,
 * length, marks, whether students can see it, how often it was sat — with
 * the four things they do to a paper on each row. The upload is two steps,
 * like the question bank's: check the file against the blueprint, then
 * create. Nothing becomes a paper until it fits.
 */

export type PaperRowView = {
  id: string;
  title: string;
  kind: 'MODEL' | 'PYQ';
  pyqYear: string | null;
  durationMin: number | null;
  totalMarks: number;
  status: 'DRAFT' | 'PUBLISHED';
  attempts: number;
  questions: number;
  hasPdf: boolean;
  createdAt: string;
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
  const [outcome, setOutcome] = useState<{tone: 'success' | 'error'; text: string} | null>(null);

  const act = (work: () => Promise<{ok: boolean; message?: string}>, done: string) =>
    startTransition(async () => {
      const result = await work();
      setOutcome(
        result.ok
          ? {tone: 'success', text: done}
          : {tone: 'error', text: result.message ?? t('failed')},
      );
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
        <Text className={styles.number}>{durationText(paper.durationMin, t)}</Text>
      ),
    },
    {
      key: 'totalMarks',
      header: t('columnMarks'),
      width: pixel(80),
      renderCell: (paper: PaperRowView) => (
        <Text className={styles.number}>{paper.totalMarks}</Text>
      ),
    },
    {
      key: 'status',
      header: t('columnStatus'),
      width: pixel(110),
      renderCell: (paper: PaperRowView) => (
        <Badge
          variant={paper.status === 'PUBLISHED' ? 'green' : 'neutral'}
          label={t(`status.${paper.status}`)}
        />
      ),
    },
    {
      key: 'attempts',
      header: t('columnAttempts'),
      width: pixel(90),
      renderCell: (paper: PaperRowView) => <Text className={styles.number}>{paper.attempts}</Text>,
    },
    {
      key: 'actions',
      header: t('columnActions'),
      width: pixel(360),
      renderCell: (paper: PaperRowView) => (
        <HStack gap={1} wrap="wrap">
          <Button
            as={Link}
            href={`/f/papers/${paper.id}`}
            variant="ghost"
            size="sm"
            label={t('preview')}
          />
          <Button
            variant="ghost"
            size="sm"
            label={paper.status === 'PUBLISHED' ? t('unpublish') : t('publish')}
            isDisabled={pending}
            onClick={() =>
              act(
                () => setPaperPublishedAction(paper.id, paper.status !== 'PUBLISHED'),
                paper.status === 'PUBLISHED'
                  ? t('unpublished', {title: paper.title})
                  : t('published', {title: paper.title}),
              )
            }
          />
          <Button
            variant="ghost"
            size="sm"
            label={t('editDetails')}
            isDisabled={pending}
            onClick={() => setEditing(paper)}
          />
          <Button
            variant="ghost"
            size="sm"
            label={t('delete')}
            isDisabled={pending || paper.attempts > 0}
            tooltip={paper.attempts > 0 ? t('deleteBlocked') : undefined}
            onClick={() => setDeleting(paper)}
          />
        </HStack>
      ),
    },
  ];

  return (
    <Stack gap={5} className={styles.page}>
      <HStack justify="between" vAlign="center" wrap="wrap" gap={3}>
        <Stack gap={1}>
          {context ? <ContextBar context={context} /> : null}
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('subtitle')}</Text>
        </Stack>
        <HStack gap={2} wrap="wrap">
          <Button
            variant="secondary"
            size="lg"
            href="/api/templates/papers"
            label={t('downloadTemplate')}
          />
          <Button
            variant="primary"
            size="lg"
            label={t('upload')}
            isDisabled={!courseId}
            onClick={() => setUploading(true)}
          />
        </HStack>
      </HStack>

      <CourseTabs courses={courses} />

      <CourseContent>
        <Stack gap={4}>
          {outcome ? (
            <Banner
              status={outcome.tone}
              collapsible={false}
              title={outcome.text}
              isDismissable
              onDismiss={() => setOutcome(null)}
            />
          ) : null}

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
            setOutcome({tone: 'success', text: t('created', {title})});
            router.refresh();
          }}
        />
      ) : null}

      {editing ? (
        <EditDialog
          paper={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setOutcome({tone: 'success', text: t('saved')});
            router.refresh();
          }}
        />
      ) : null}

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
    </Stack>
  );
}

/** "Model paper", or "PYQ 2023" — the badge students see, the same words (D-126). */
export function KindBadge({paper}: {paper: {kind: Kind; pyqYear: string | null}}) {
  const t = useTranslations('papers');
  if (paper.kind === 'MODEL') return <Badge variant="purple" label={t('kind.MODEL')} />;
  const year = paper.pyqYear?.match(/\b(19|20)\d{2}\b/)?.[0] ?? paper.pyqYear;
  return <Badge variant="blue" label={year ? t('kind.PYQyear', {year}) : t('kind.PYQ')} />;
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
  const [duration, setDuration] = useState(String(defaultDuration));
  const [file, setFile] = useState<File | null>(null);
  const [pdf, setPdf] = useState<File | null>(null);
  const [inPractice, setInPractice] = useState(true);
  const [problems, setProblems] = useState<string[]>([]);
  const [review, setReview] = useState<ReviewView | null>(null);
  const [pending, startTransition] = useTransition();

  const check = () =>
    startTransition(async () => {
      setProblems([]);
      const body = new FormData();
      body.set('courseId', courseId);
      body.set('kind', kind);
      body.set('title', title);
      body.set('year', year);
      body.set('duration', duration);
      if (file) body.set('file', file);
      if (pdf) body.set('pdf', pdf);
      const response = await fetch('/api/papers/import', {method: 'POST', body});
      const result = (await response.json()) as
        ({ok: true} & ReviewView) | {ok: false; problems?: string[]; message?: string};
      if (!result.ok) {
        setProblems(result.problems ?? [result.message ?? t('failed')]);
        return;
      }
      setReview(result);
    });

  const create = () =>
    startTransition(async () => {
      if (!review) return;
      const result = await createUploadedPaperAction(review.id, inPractice);
      if (result.ok) onCreated(title);
      else setProblems([result.message ?? t('failed')]);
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
              <Stack className={styles.grow}>
                <TextInput label={t('fieldTitle')} value={title} onChange={setTitle} width="100%" />
              </Stack>
              {kind === 'PYQ' ? (
                <TextInput
                  label={t('fieldYear')}
                  placeholder={t('fieldYearPlaceholder')}
                  value={year}
                  onChange={setYear}
                  width={160}
                />
              ) : null}
              <TextInput
                label={t('fieldDuration')}
                value={duration}
                onChange={setDuration}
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
              isDisabled={!file || title.trim() === '' || pending}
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
        <Text className={styles.number}>
          {t('foundOf', {found: row.found, expected: row.expected})}
        </Text>
      ),
    },
    {
      key: 'expectedMarks',
      header: t('columnMarks'),
      width: pixel(80),
      renderCell: (row: SectionCheckView) => (
        <Text className={styles.number}>{row.expectedMarks}</Text>
      ),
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
  const [kind, setKind] = useState<Kind>(paper.kind);
  const [title, setTitle] = useState(paper.title);
  const [year, setYear] = useState(paper.pyqYear ?? '');
  const [duration, setDuration] = useState(String(paper.durationMin ?? ''));
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () =>
    startTransition(async () => {
      const result = await updatePaperDetailsAction(paper.id, {
        title,
        kind,
        pyqYear: kind === 'PYQ' ? year : null,
        durationMin: Number(duration),
      });
      if (result.ok) onSaved();
      else setProblem(result.message ?? t('failed'));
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
        <SegmentedControl
          label={t('fieldType')}
          value={kind}
          onChange={(value) => setKind(value as Kind)}
        >
          <SegmentedControlItem value="MODEL" label={t('kind.MODEL')} />
          <SegmentedControlItem value="PYQ" label={t('kind.PYQ')} />
        </SegmentedControl>
        <TextInput label={t('fieldTitle')} value={title} onChange={setTitle} width="100%" />
        <HStack gap={3} wrap="wrap">
          {kind === 'PYQ' ? (
            <TextInput label={t('fieldYear')} value={year} onChange={setYear} width={160} />
          ) : null}
          <TextInput
            label={t('fieldDuration')}
            value={duration}
            onChange={setDuration}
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
            isDisabled={pending}
            onClick={save}
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}
