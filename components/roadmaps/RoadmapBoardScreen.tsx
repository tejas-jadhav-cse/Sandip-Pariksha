'use client';

import {useRef, useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {Text} from '@astryxdesign/core/Text';
import {useTranslations} from 'next-intl';
import {Dialog} from '@astryxdesign/core/Dialog';
import {confirmSeed, previewSeed} from '@/app/f/roadmaps/actions';
import type {SeedPlan} from '@/lib/roadmaps/seed-syllabus-types';
import {ContextBar, type StructureContext} from '@/components/structure/ContextBar';
import {CourseContent, CourseTabs, type CourseOption} from '@/components/shell/CourseSwitcher';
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

export function RoadmapBoardScreen({board, courses, context}: Props) {
  const t = useTranslations('roadmapBoard');
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const bulkInput = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<SeedPlan | null>(null);
  const [seeding, setSeeding] = useState(false);

  /**
   * Shows what seeding this chapter's syllabus would change, before it does.
   *
   * The chapter already carries a question bank and a year of answers, so
   * the diff is the point: a teacher sees exactly what is added and renamed,
   * and what the new poster no longer mentions is reported rather than
   * deleted.
   */
  const openSeed = async (chapterId: string) => {
    setOutcome(null);
    const result = await previewSeed(chapterId);
    if (result.ok) setPlan(result.plan);
    else setOutcome({tone: 'error', text: result.message});
  };

  const applyPlan = async () => {
    if (!plan) return;
    setSeeding(true);
    const result = await confirmSeed(plan.chapterId);
    setSeeding(false);
    setPlan(null);
    setOutcome(
      result.ok
        ? {
            tone: 'success',
            text: t('seeded', {
              topics: result.result.topicsCreated,
              concepts: result.result.conceptsCreated,
            }),
          }
        : {tone: 'error', text: result.message},
    );
    router.refresh();
  };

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

    for (const file of [...files]) {
      const row = matchRow(board.rows, file.name);
      if (!row) {
        unplaced.push(file.name);
        continue;
      }

      const body = new FormData();
      body.set('subjectId', board.subjectId);
      if (row.chapterId) body.set('chapterId', row.chapterId);
      body.set('file', file);

      const response = await fetch('/api/roadmaps/upload', {method: 'POST', body});
      const result = (await response.json()) as {ok: boolean; message?: string};
      if (result.ok) placed.push(row.title);
      else unplaced.push(`${file.name} — ${result.message ?? t('failed')}`);
    }

    setBusy(null);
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
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          {context ? <ContextBar context={context} /> : null}
          <Heading level={1}>{t('title')}</Heading>
        </div>

        <div className={styles.headerActions}>
          <input
            ref={bulkInput}
            type="file"
            multiple
            accept=".html,.htm,.zip"
            className={styles.hiddenInput}
            onChange={(event) => {
              const files = event.target.files;
              if (files && files.length > 0) void uploadMany(files);
              event.target.value = '';
            }}
          />
          <Button
            variant="primary"
            label={t('uploadMany')}
            isLoading={busy === 'bulk'}
            isDisabled={!board}
            onClick={() => bulkInput.current?.click()}
          />
        </div>
      </header>

      <CourseTabs courses={courses} />

      <CourseContent>
        {outcome ? (
          <p
            className={styles.outcome}
            data-tone={outcome.tone}
            role="status"
            data-testid="roadmap-outcome"
          >
            {outcome.text}
          </p>
        ) : null}

        <ul className={styles.rows}>
          {(board?.rows ?? []).map((row) => (
            <RoadmapSlot
              key={row.chapterId ?? 'complete'}
              row={row}
              busy={busy === (row.chapterId ?? 'complete')}
              onPick={(file) => void upload(row, file)}
              onSeed={row.chapterId ? () => void openSeed(row.chapterId!) : undefined}
            />
          ))}
        </ul>

        {board ? null : (
          <EmptyState
            icon={<Network size={32} aria-hidden="true" />}
            title={t('noSubject')}
            description={t('noSubjectHint')}
          />
        )}
      </CourseContent>

      {plan ? (
        <Dialog
          isOpen
          onOpenChange={(open) => {
            if (!open) setPlan(null);
          }}
          purpose="form"
          width={560}
        >
          <Heading level={3}>
            {t('seedTitle', {chapter: plan.chapterNumber, name: plan.chapterName})}
          </Heading>
          <SeedDiff plan={plan} />
          <div className={styles.dialogActions}>
            <Button variant="secondary" label={t('cancel')} onClick={() => setPlan(null)} />
            <Button
              variant="primary"
              label={t('seedConfirm')}
              isLoading={seeding}
              isDisabled={
                plan.diff.topicsAdded.length +
                  plan.diff.topicsRenamed.length +
                  plan.diff.conceptsAdded.length ===
                0
              }
              onClick={() => void applyPlan()}
            />
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

/** What the seed would change, in the order a teacher cares about. */
function SeedDiff({plan}: {plan: SeedPlan}) {
  const t = useTranslations('roadmapBoard');
  const {diff} = plan;
  const added = diff.conceptsAdded.reduce((sum, group) => sum + group.concepts.length, 0);

  // The summary says what is left to **do**, which is not the same as
  // whether there is anything to say. A chapter can be fully seeded and
  // still have rows the new poster no longer mentions, and those are listed
  // below either way.
  const toDo = diff.topicsAdded.length + diff.topicsRenamed.length + diff.conceptsAdded.length;

  return (
    <div className={styles.diff}>
      <Text>
        {toDo === 0
          ? t('seedNothing')
          : t('seedSummary', {
              topics: diff.topicsAdded.length,
              concepts:
                added + diff.topicsAdded.reduce((sum, topic) => sum + topic.concepts.length, 0),
              renamed: diff.topicsRenamed.length,
            })}
      </Text>

      {diff.topicsAdded.length > 0 ? (
        <section>
          <Text weight="semibold">{t('seedNewTopics')}</Text>
          <ul className={styles.diffList}>
            {diff.topicsAdded.map((topic) => (
              <li key={topic.number}>
                {topic.number} {topic.name}
                <span className={styles.diffCount}>
                  {t('seedConceptCount', {count: topic.concepts.length})}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {diff.conceptsAdded.length > 0 ? (
        <section>
          <Text weight="semibold">{t('seedNewConcepts')}</Text>
          <ul className={styles.diffList}>
            {diff.conceptsAdded.map((group) => (
              <li key={group.topicNumber}>
                {group.topicNumber}: {group.concepts.map((concept) => concept.name).join(', ')}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {diff.topicsRenamed.length > 0 ? (
        <section>
          <Text weight="semibold">{t('seedRenamed')}</Text>
          <ul className={styles.diffList}>
            {diff.topicsRenamed.map((renamed) => (
              <li key={renamed.number}>
                {renamed.number}: {renamed.from} → {renamed.to}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {diff.topicsOrphaned.length + diff.conceptsOrphaned.length > 0 ? (
        <section>
          <Text weight="semibold">{t('seedOrphans')}</Text>
          {/* Reported, never deleted: these carry questions and a year of
              student answers, and a drawing does not get to remove them. */}
          <Text type="supporting">{t('seedOrphansWhy')}</Text>
          <ul className={styles.diffList}>
            {[...diff.topicsOrphaned, ...diff.conceptsOrphaned].map((row) => (
              <li key={`${row.number}-${row.name}`}>
                {row.number} {row.name}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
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
  onSeed,
}: {
  row: RoadmapRow;
  busy: boolean;
  onPick: (file: File) => void;
  /** Absent for the complete map, which is not one chapter's syllabus. */
  onSeed?: () => void;
}) {
  const t = useTranslations('roadmapBoard');
  const input = useRef<HTMLInputElement>(null);

  return (
    <li className={styles.row} data-state={row.state}>
      <div className={styles.rowMain}>
        <div className={styles.rowTitle}>
          <Text weight="semibold">{row.title}</Text>
          <StateBadge row={row} />
        </div>

        {row.isReadable ? (
          <Text type="supporting">
            {t('liveDetail', {
              concepts: row.concepts,
              width: row.width,
              height: row.height,
              revision: row.revision,
            })}
          </Text>
        ) : null}

        {row.state === 'FAILED' && row.failReason ? (
          <Text type="supporting" className={styles.problem}>
            {/* Which failure it was matters: one means nothing is published,
                the other that students still have yesterday's. */}
            {row.isReadable ? t('replacementFailed', {reason: row.failReason}) : row.failReason}
          </Text>
        ) : null}

        {row.warnings.map((warning) => (
          <Text key={warning} type="supporting" className={styles.warning}>
            {warning}
          </Text>
        ))}

        {row.state === 'PROCESSING' ? (
          <div className={styles.progress}>
            <ProgressBar value={row.percent ?? 5} max={100} label={row.step ?? t('working')} />
            <Text type="supporting">{row.step ?? t('working')}</Text>
          </div>
        ) : null}
      </div>

      <div className={styles.rowActions}>
        {row.assetId && row.state === 'LIVE' ? (
          <Link href={`/f/roadmaps/${row.assetId}`} className={styles.preview}>
            {t('preview')}
          </Link>
        ) : null}

        {onSeed && row.state === 'LIVE' ? (
          <Button variant="ghost" size="sm" label={t('seed')} onClick={onSeed} />
        ) : null}

        <input
          ref={input}
          type="file"
          accept=".html,.htm,.zip"
          className={styles.hiddenInput}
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
      </div>
    </li>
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
      {row.isReadable ? <Badge label={t('live')} variant="success" /> : null}
      {row.state === 'PROCESSING' ? <Badge label={t('processing')} variant="warning" /> : null}
      {row.state === 'FAILED' ? (
        <Badge label={row.isReadable ? t('lastUploadFailed') : t('failed')} variant="error" />
      ) : null}
      {row.state === 'EMPTY' ? <Badge label={t('empty')} variant="neutral" /> : null}
    </>
  );
}
