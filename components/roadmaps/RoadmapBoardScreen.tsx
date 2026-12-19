'use client';

import {useEffect, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {InfoTip} from '@astryxdesign/core/InfoTip';
import {List, ListItem} from '@astryxdesign/core/List';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {HStack, Stack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {useTranslations} from 'next-intl';
import {PageFrame} from '@/components/layout/PageFrame';
import {ContextBar, type StructureContext} from '@/components/structure/ContextBar';
import {
  CourseContent,
  CourseTabs,
  hasCourseTabs,
  type CourseOption,
} from '@/components/shell/CourseSwitcher';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Network} from 'lucide-react';
import type {RoadmapBoard, RoadmapRow} from '@/lib/roadmaps/faculty';
import {targetFromFileName} from '@/lib/roadmaps/file-names';
import styles from './RoadmapBoardScreen.module.css';

/**
 * Putting roadmaps up (M10A §7).
 *
 * One row per slot — the complete-syllabus map and every chapter — so the
 * question a teacher actually has, "which chapters still have none", is
 * answered by looking down the page rather than by comparing two lists.
 *
 * Uploading is a file picker per row and a bulk drop for the whole folder.
 * Nothing here is a wizard: a teacher who has just exported seven posters
 * wants to hand over seven files, and a teacher fixing one wants to replace
 * one.
 */

interface Props {
  /** Null when the course has no subject to hang roadmaps on yet. */
  board: RoadmapBoard | null;
  courses: CourseOption[];
  context: StructureContext | null;
}

interface Outcome {
  tone: 'success' | 'error';
  text: string;
}

/** How often the board looks again while a roadmap is rendering. */
const POLL_MS = 4000;

export function RoadmapBoardScreen({board, courses, context}: Props) {
  const t = useTranslations('roadmapBoard');
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [progress, setProgress] = useState<{done: number; total: number} | null>(null);
  const bulkInput = useRef<HTMLInputElement>(null);

  // A rendering row only changes on the server: look again every few
  // seconds while any row is rendering, and stop when none is.
  const isRendering = board?.rows.some((row) => row.state === 'PROCESSING') ?? false;
  useEffect(() => {
    if (!isRendering) return;
    const timer = window.setInterval(() => router.refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [isRendering, router]);

  const upload = async (row: RoadmapRow, file: File) => {
    if (!board) return;
    setBusy(row.chapterId ?? 'complete');
    setOutcome(null);

    const body = new FormData();
    body.set('subjectId', board.subjectId);
    if (row.chapterId) body.set('chapterId', row.chapterId);
    body.set('file', file);

    try {
      const response = await fetch('/api/roadmaps/upload', {method: 'POST', body});
      const result = (await response.json()) as {ok: boolean; message?: string};
      setOutcome(
        result.ok
          ? {tone: 'success', text: t('queued', {title: row.title})}
          : {tone: 'error', text: result.message ?? t('failed')},
      );
    } catch {
      setOutcome({tone: 'error', text: t('failed')});
    } finally {
      setBusy(null);
      router.refresh();
    }
  };

  /**
   * The whole folder at once, each file placed by its name.
   *
   * A file whose name does not say which chapter it is comes back named
   * rather than guessed at: a roadmap filed under the wrong chapter is worse
   * than one not filed at all, and the teacher can place it in its own row.
   */
  const uploadMany = async (files: FileList) => {
    if (!board) return;
    setBusy('bulk');
    setOutcome(null);

    const placed: string[] = [];
    const unplaced: string[] = [];
    const all = [...files];
    setProgress({done: 0, total: all.length});

    for (const [index, file] of all.entries()) {
      const row = matchRow(board.rows, file.name);
      if (!row) {
        unplaced.push(file.name);
        setProgress({done: index + 1, total: all.length});
        continue;
      }

      const body = new FormData();
      body.set('subjectId', board.subjectId);
      if (row.chapterId) body.set('chapterId', row.chapterId);
      body.set('file', file);

      // One file failing — the network, a server error page instead of
      // JSON — is reported against that file; the rest still go.
      try {
        const response = await fetch('/api/roadmaps/upload', {method: 'POST', body});
        const result = (await response.json()) as {ok: boolean; message?: string};
        if (result.ok) placed.push(row.title);
        else unplaced.push(`${file.name} — ${result.message ?? t('failed')}`);
      } catch {
        unplaced.push(`${file.name} — ${t('networkFailed')}`);
      }
      setProgress({done: index + 1, total: all.length});
    }

    setBusy(null);
    setProgress(null);
    setOutcome({
      tone: unplaced.length > 0 ? 'error' : 'success',
      text:
        unplaced.length > 0
          ? t('bulkPartly', {done: placed.length, left: unplaced.join(', ')})
          : t('bulkDone', {count: placed.length}),
    });
    router.refresh();
  };

  return (
    <PageFrame
      title={t('title')}
      subtitle={
        <>
          {t('purpose')}{' '}
          {/* How a roadmap fills in topics and concepts: worth knowing, not
              worth the subtitle. */}
          <InfoTip content={t('seedNote')} label={t('seedNoteLabel')} />
        </>
      }
      before={context ? <ContextBar context={context} /> : undefined}
      actions={
        <>
          <input
            ref={bulkInput}
            type="file"
            multiple
            accept=".html,.htm,.zip"
            hidden
            onChange={(event) => {
              const files = event.target.files;
              if (files && files.length > 0) void uploadMany(files);
              event.target.value = '';
            }}
          />
          {progress ? (
            <Text color="secondary" role="status">
              {t('bulkProgress', {done: progress.done, total: progress.total})}
            </Text>
          ) : null}
          <Button
            variant="primary"
            label={t('uploadMany')}
            isLoading={busy === 'bulk'}
            isDisabled={!board || busy !== null}
            onClick={() => bulkInput.current?.click()}
          />
        </>
      }
      tabs={hasCourseTabs(courses) ? <CourseTabs courses={courses} /> : undefined}
    >
      <CourseContent>
        {outcome ? (
          <Stack role="status" data-testid="roadmap-outcome">
            <Banner
              status={outcome.tone}
              collapsible={false}
              title={outcome.text}
              isDismissable
              onDismiss={() => setOutcome(null)}
            />
          </Stack>
        ) : null}

        {board ? (
          <Card padding={2}>
            <Stack data-testid="roadmap-slots">
              <List hasDividers>
                {board.rows.map((row) => (
                  <RoadmapSlot
                    key={row.chapterId ?? 'complete'}
                    row={row}
                    busy={busy === (row.chapterId ?? 'complete')}
                    onPick={(file) => void upload(row, file)}
                  />
                ))}
              </List>
            </Stack>
          </Card>
        ) : (
          <EmptyState
            icon={<Network size={32} aria-hidden="true" />}
            title={t('noSubject')}
            description={t('noSubjectHint')}
          />
        )}
      </CourseContent>
    </PageFrame>
  );
}

/** The row a filename names, or none. */
function matchRow(rows: readonly RoadmapRow[], fileName: string): RoadmapRow | null {
  const target = targetFromFileName(fileName);
  if (!target) return null;
  return 'complete' in target
    ? (rows.find((row) => row.chapterId === null) ?? null)
    : (rows.find((row) => row.chapterNumber === target.chapterNumber) ?? null);
}

function RoadmapSlot({
  row,
  busy,
  onPick,
}: {
  row: RoadmapRow;
  busy: boolean;
  onPick: (file: File) => void;
  /** Absent for the complete map, which is not one chapter's syllabus. */
}) {
  const t = useTranslations('roadmapBoard');
  const input = useRef<HTMLInputElement>(null);

  return (
    <ListItem
      align="first-line"
      label={
        <HStack as="span" gap={2} vAlign="center" wrap="wrap">
          <Text weight="semibold">{row.title}</Text>
          <StateBadge row={row} />
        </HStack>
      }
      description={
        <VStack as="span" gap={1}>
          {row.isReadable ? (
            <Text type="supporting" color="secondary">
              {t('liveDetail', {
                concepts: row.concepts,
                width: row.width,
                height: row.height,
                revision: row.revision,
              })}
            </Text>
          ) : null}

          {row.state === 'FAILED' && row.failReason ? (
            <Stack as="span" className={styles.problem}>
              <Text type="supporting" color="inherit">
                {/* Which failure it was matters: one means nothing is published,
                    the other that students still have yesterday's. */}
                {row.isReadable ? t('replacementFailed', {reason: row.failReason}) : row.failReason}
              </Text>
            </Stack>
          ) : null}

          {row.warnings.map((warning) => (
            <Text key={warning} type="supporting" color="secondary">
              {warning}
            </Text>
          ))}

          {row.state === 'PROCESSING' ? (
            <VStack as="span" gap={1}>
              <ProgressBar value={row.percent ?? 5} max={100} label={row.step ?? t('working')} />
              <Text type="supporting" color="secondary">
                {row.step ?? t('working')}
              </Text>
            </VStack>
          ) : null}
        </VStack>
      }
      endContent={
        <HStack gap={2} vAlign="center">
          {row.assetId && row.state === 'LIVE' ? (
            <Button
              href={`/f/roadmaps/${row.assetId}`}
              variant="ghost"
              size="sm"
              label={t('preview')}
            />
          ) : null}

          <input
            ref={input}
            type="file"
            accept=".html,.htm,.zip"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onPick(file);
              event.target.value = '';
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            label={row.state === 'EMPTY' ? t('upload') : t('replace')}
            isLoading={busy}
            onClick={() => input.current?.click()}
          />
        </HStack>
      }
    />
  );
}

/**
 * What students see, and what the last upload did — in that order.
 *
 * A failed replacement is two facts, and showing only the second ("failed")
 * tells a teacher their chapter has no roadmap while the class is reading
 * one (D-93).
 */
function StateBadge({row}: {row: RoadmapRow}) {
  const t = useTranslations('roadmapBoard');

  return (
    <>
      {row.isReadable ? <Badge label={t('live')} variant="green" /> : null}
      {row.state === 'PROCESSING' ? <Badge label={t('processing')} variant="yellow" /> : null}
      {row.state === 'FAILED' ? (
        <Badge label={row.isReadable ? t('lastUploadFailed') : t('failed')} variant="red" />
      ) : null}
      {row.state === 'EMPTY' ? <Badge label={t('empty')} variant="neutral" /> : null}
    </>
  );
}
