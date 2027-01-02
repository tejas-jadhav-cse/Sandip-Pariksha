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
import {Heading} from '@astryxdesign/core/Heading';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Table, pixel, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {FileText} from 'lucide-react';
import {
  type PaperActionState,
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
 * Papers (D-126): a course's shared papers, for practice and for live exams.
 *
 * Generate paper draws a new one from the question bank (D-171); nothing is
 * built or uploaded by hand. A live exam paper's "Published" reads Ready: it
 * is offered in Create live exam, never shown to students.
 *
 * One table: type, length, marks, whether students can see it, how often it
 * was sat — with Preview in sight on each row and the rest (publish or
 * unpublish, edit details, delete) behind an Astryx MoreMenu. Unpublishing
 * asks first, since it takes the paper away from students.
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
  liveExams: number;
};

type Kind = 'MODEL' | 'PYQ';

export function PapersScreen({
  courses,
  courseId,
  context,
  canGenerate,
  papers,
}: {
  courses: CourseOption[];
  courseId: string;
  context: StructureContext | null;
  /** The course has a blueprint to generate against. */
  canGenerate: boolean;
  papers: PaperRowView[];
}) {
  const t = useTranslations('papers');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<PaperRowView | null>(null);
  const [deleting, setDeleting] = useState<PaperRowView | null>(null);
  const [unpublishing, setUnpublishing] = useState<PaperRowView | null>(null);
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
      width: pixel(140),
      renderCell: (paper: PaperRowView) => {
        const live = paper.kind === 'LIVE';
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
              href={`/f/papers/${paper.id}`}
              variant="secondary"
              size="sm"
              label={t('preview')}
            />
            <MoreMenu
              label={t('rowActions', {title: paper.title})}
              size="sm"
              alignment="end"
              isDisabled={pending}
              items={[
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
        <Button
          variant="primary"
          href={`/f/papers/generate?course=${courseId}`}
          label={t('generate')}
          isDisabled={!canGenerate}
          tooltip={canGenerate ? undefined : t('error.noBlueprint')}
        />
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

/** "Practice paper", "PYQ 2023" — the badge students see, the same words (D-126). */
export function KindBadge({
  paper,
}: {
  paper: {kind: Kind | 'LIVE'; pyqYear: string | null; built: boolean};
}) {
  const t = useTranslations('papers');
  if (paper.kind === 'MODEL') {
    return <Badge variant="purple" label={paper.built ? t('kind.PRACTICE') : t('kind.MODEL')} />;
  }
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
            min={5}
            max={600}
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
