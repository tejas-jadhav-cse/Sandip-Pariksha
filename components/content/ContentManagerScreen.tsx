'use client';

import {useState, useTransition} from 'react';
import {ContextBar, type StructureContext} from '../structure/ContextBar';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Heading} from '@astryxdesign/core/Heading';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Switch} from '@astryxdesign/core/Switch';
import {Table, pixel, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {
  type ContentActionState,
  setAllowDownloadAction,
  setContentStatusAction,
} from '@/app/f/content/actions';
import styles from './ContentManagerScreen.module.css';
import type {ChapterSummaryView, ContentManagerData, SlotRowView, StreamOptionView} from './types';

/**
 * Syllabus content (spec §12.3, §13.4).
 *
 * The screen answers one question first — what is still missing — so a slot is
 * a row whether or not it holds a file. Six slots per chapter plus three per
 * concept is a lot of rows, which is exactly why they are rows and not cards:
 * a teacher scanning for "Missing" reads a column, not a grid.
 */

const EMPTY: ContentActionState = {ok: true};

/**
 * Posts a file to one of the upload routes (spec §0.8).
 *
 * A network failure has to read like every other refusal, or the dialog would
 * sit there pending with nothing said.
 */
async function postFile(url: string, formData: FormData): Promise<ContentActionState> {
  try {
    const response = await fetch(url, {method: 'POST', body: formData});
    return (await response.json()) as ContentActionState;
  } catch {
    return {ok: false, message: 'The upload did not reach the server. Try again.'};
  }
}

interface Target {
  slot: SlotRowView['slot'];
  owner: SlotRowView['owner'];
  ownerId: string;
  ownerLabel: string;
  replacing: boolean;
}

export function ContentManagerScreen({
  streams,
  data,
  context,
}: {
  context: StructureContext | null;
  streams: StreamOptionView[];
  data: ContentManagerData | null;
}) {
  const t = useTranslations('content');
  const router = useRouter();

  const [chapterId, setChapterId] = useState(data?.chapters[0]?.id ?? '');
  const [target, setTarget] = useState<Target | null>(null);
  const [isBulkOpen, setBulkOpen] = useState(false);

  if (!data) {
    return (
      <Stack gap={4} className={styles.page}>
        <Heading level={1}>{t('title')}</Heading>
        <Card padding={6}>
          <Stack gap={2}>
            <Heading level={3}>{t('noVersionTitle')}</Heading>
            <Text color="secondary">{t('noVersionBody')}</Text>
            <HStack>
              <Button variant="secondary" href="/sa/syllabus" label={t('goToSyllabus')} />
            </HStack>
          </Stack>
        </Card>
      </Stack>
    );
  }

  const chapter =
    data.chapters.find((candidate) => candidate.id === chapterId) ?? data.chapters[0] ?? null;
  const rows = chapter ? (data.rowsByChapter[chapter.id] ?? []) : [];

  const totals = data.chapters.reduce(
    (sum, entry) => ({
      filled: sum.filled + entry.filled,
      published: sum.published + entry.published,
      total: sum.total + entry.total,
    }),
    {filled: 0, published: 0, total: 0},
  );

  return (
    <Stack gap={5} className={styles.page}>
      <HStack justify="between" vAlign="center" wrap="wrap" gap={3}>
        <Stack gap={0}>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">
            {t('subtitle', {
              stream: data.streamName,
              version: data.versionLabel,
              published: totals.published,
              total: totals.total,
            })}
          </Text>
          {/* Where this tree sits: School › Class › Course › Subject (§2.1).
              A course may hold more than one subject, and these chapters are
              one subject's. */}
          {context ? <ContextBar context={context} /> : null}
        </Stack>
        <HStack gap={2} wrap="wrap" vAlign="center">
          {streams.length > 1 ? (
            <SegmentedControl
              label={t('streamPicker')}
              size="sm"
              value={data.streamId}
              onChange={(value) => router.push(`/f/content?stream=${value}`)}
            >
              {streams.map((stream) => (
                <SegmentedControlItem
                  key={stream.streamId}
                  value={stream.streamId}
                  label={stream.streamName}
                />
              ))}
            </SegmentedControl>
          ) : null}
          <Button variant="secondary" label={t('bulkUpload')} onClick={() => setBulkOpen(true)} />
        </HStack>
      </HStack>

      <CoverageCard chapters={data.chapters} />

      <Stack className={styles.panes}>
        <Card padding={3}>
          <Stack gap={1}>
            <Stack padding={2} gap={0}>
              <Text weight="semibold" display="block">
                {t('chapters')}
              </Text>
              <Text color="secondary" type="supporting" display="block">
                {t('chapterPaneHint')}
              </Text>
            </Stack>
            {data.chapters.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`${styles.chapterButton} ${
                  entry.id === chapter?.id ? styles.chapterButtonSelected : ''
                }`}
                aria-current={entry.id === chapter?.id ? 'true' : undefined}
                onClick={() => setChapterId(entry.id)}
              >
                <Text color="inherit">
                  {entry.number} {entry.name}
                </Text>
                <Text color="secondary" type="supporting" display="block">
                  {t('chapterSlots', {published: entry.published, total: entry.total})}
                </Text>
              </button>
            ))}
          </Stack>
        </Card>

        <Card padding={0}>
          <Stack gap={0}>
            <Stack gap={1} padding={5}>
              <Heading level={2}>
                {chapter ? `${chapter.number} ${chapter.name}` : t('noChapter')}
              </Heading>
              <Text color="secondary" type="supporting">
                {chapter
                  ? t('chapterMeta', {code: chapter.code, concepts: chapter.concepts})
                  : t('noChapterBody')}
              </Text>
            </Stack>

            <Stack className={styles.tableScroll}>
              <SlotTable rows={rows} onUpload={setTarget} />
            </Stack>
          </Stack>
        </Card>
      </Stack>

      <UploadDialog target={target} onClose={() => setTarget(null)} />
      <BulkDialog
        isOpen={isBulkOpen}
        versionId={data.versionId}
        onClose={() => setBulkOpen(false)}
      />
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Coverage
// ---------------------------------------------------------------------------

/** Spec §12.3: a chapter under 60 % published is called out in red. */
const LOW_COVERAGE = 60;
const MID_COVERAGE = 85;

function CoverageCard({chapters}: {chapters: ChapterSummaryView[]}) {
  const t = useTranslations('content');

  const columns = [
    {
      key: 'name',
      header: t('columnChapter'),
      renderCell: (row: ChapterSummaryView) => (
        <Text>
          {row.number} {row.name}
        </Text>
      ),
    },
    {
      key: 'bar',
      header: t('columnCoverage'),
      width: pixel(220),
      renderCell: (row: ChapterSummaryView) => (
        <Stack as="span" className={styles.bar}>
          <Stack
            as="span"
            className={`${styles.barFill} ${
              row.percent < LOW_COVERAGE
                ? styles.barFillLow
                : row.percent < MID_COVERAGE
                  ? styles.barFillMid
                  : ''
            }`}
            style={{width: `${row.percent}%`}}
          />
        </Stack>
      ),
    },
    {
      key: 'percent',
      header: t('columnPublished'),
      width: pixel(150),
      renderCell: (row: ChapterSummaryView) => (
        <Text color={row.percent < LOW_COVERAGE ? 'accent' : 'secondary'}>
          {t('slotsOf', {published: row.published, total: row.total, percent: row.percent})}
        </Text>
      ),
    },
    {
      key: 'filled',
      header: t('columnUploaded'),
      width: pixel(130),
      renderCell: (row: ChapterSummaryView) => (
        <Text color="secondary">{t('filledOf', {filled: row.filled, total: row.total})}</Text>
      ),
    },
    {
      // Slots and questions are two different kinds of empty, and a chapter
      // with every note uploaded and no approved Q4 still cannot make a paper
      // (spec §12.3).
      key: 'questions',
      header: t('columnQuestions'),
      width: pixel(150),
      renderCell: (row: ChapterSummaryView) => (
        <Text
          color={
            row.questionsNeed > 0 && row.questionsHave < row.questionsNeed ? 'accent' : 'secondary'
          }
        >
          {t('questionsOf', {have: row.questionsHave, need: row.questionsNeed})}
        </Text>
      ),
    },
  ];

  return (
    <Card padding={0}>
      <Stack gap={0}>
        <Stack gap={1} padding={5}>
          <Heading level={2}>{t('coverageTitle')}</Heading>
          <Text color="secondary" type="supporting">
            {t('coverageSubtitle')}
          </Text>
        </Stack>
        <Table data={chapters} columns={columns} idKey="id" density="compact" hasHover />
      </Stack>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Slots
// ---------------------------------------------------------------------------

function SlotTable({rows, onUpload}: {rows: SlotRowView[]; onUpload: (target: Target) => void}) {
  const t = useTranslations('content');
  const router = useRouter();
  const [state, setState] = useState<ContentActionState>(EMPTY);
  const [pending, startTransition] = useTransition();

  const run = (action: typeof setContentStatusAction, fields: Record<string, string>): void => {
    const formData = new FormData();
    for (const [key, value] of Object.entries(fields)) formData.append(key, value);

    startTransition(async () => {
      const result = await action(EMPTY, formData);
      setState(result);
      if (result.ok) router.refresh();
    });
  };

  const columns = [
    {
      key: 'ownerLabel',
      header: t('columnWhere'),
      width: pixel(190),
      renderCell: (row: SlotRowView) => (
        <Stack gap={0}>
          <Text>{row.ownerLabel}</Text>
          <Text type="code" color="secondary" display="block">
            {row.ownerCode}
          </Text>
        </Stack>
      ),
    },
    {
      key: 'slot',
      header: t('columnSlot'),
      width: pixel(160),
      renderCell: (row: SlotRowView) => <Text>{t(`slot.${row.slot}`)}</Text>,
    },
    {
      key: 'file',
      // The one column that has to breathe: everything else is a fixed width,
      // and without a share of its own this one collapsed to "Nothi…".
      width: proportional(1),
      header: t('columnFile'),
      renderCell: (row: SlotRowView) =>
        row.item ? (
          <Stack gap={0}>
            <Text>{row.item.title}</Text>
            <Text color="secondary" type="supporting" display="block">
              {t('fileMeta', {
                size: formatSize(row.item.sizeBytes),
                version: row.item.version,
              })}
              {row.item.mime === 'application/pdf' && !row.item.hasExtractedText
                ? ` · ${t('noText')}`
                : ''}
            </Text>
          </Stack>
        ) : (
          <Text color="secondary">{t('empty')}</Text>
        ),
    },
    {
      key: 'status',
      header: t('columnStatus'),
      width: pixel(120),
      renderCell: (row: SlotRowView) =>
        !row.item ? (
          <Badge variant="neutral" label={t('statusMissing')} />
        ) : row.item.status === 'PUBLISHED' ? (
          <Badge variant="green" label={t('statusPublished')} />
        ) : (
          <Badge variant="yellow" label={t('statusDraft')} />
        ),
    },
    {
      key: 'actions',
      header: '',
      width: pixel(290),
      renderCell: (row: SlotRowView) => (
        <HStack gap={1} wrap="wrap" vAlign="center">
          <Button
            variant="secondary"
            size="sm"
            label={row.item ? t('replace') : t('upload')}
            isDisabled={pending}
            onClick={() =>
              onUpload({
                slot: row.slot,
                owner: row.owner,
                ownerId: row.ownerId,
                ownerLabel: `${row.ownerLabel} · ${t(`slot.${row.slot}`)}`,
                replacing: row.item !== null,
              })
            }
          />
          {row.item ? (
            <>
              <Button
                variant="ghost"
                size="sm"
                href={`/api/content/${row.item.id}`}
                target="_blank"
                label={t('view')}
              />
              <Button
                variant="ghost"
                size="sm"
                label={row.item.status === 'PUBLISHED' ? t('unpublish') : t('publish')}
                isDisabled={pending}
                onClick={() =>
                  run(setContentStatusAction, {
                    id: row.item?.id ?? '',
                    status: row.item?.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED',
                  })
                }
              />
              <Switch
                size="sm"
                label={t('allowDownload')}
                isLabelHidden
                labelTooltip={t('allowDownloadHint')}
                value={row.item.allowDownload}
                isDisabled={pending}
                onChange={(next) =>
                  run(setAllowDownloadAction, {
                    id: row.item?.id ?? '',
                    allowDownload: String(next),
                  })
                }
              />
            </>
          ) : null}
        </HStack>
      ),
    },
  ];

  return (
    <Stack gap={0}>
      {state.ok === false && state.message ? (
        <Stack as="span" className={styles.errorText} padding={4}>
          <Text color="inherit">{state.message}</Text>
        </Stack>
      ) : null}
      <Table
        data={rows}
        columns={columns}
        idKey="key"
        density="compact"
        hasHover
        // Wrapping, not truncating: a file's title is the one thing on this
        // row a teacher is reading, and "Advanced Web Desig…" tells them
        // nothing. The rows are tall enough for two lines already.
        textOverflow="wrap"
        emptyState={<Text color="secondary">{t('noSlots')}</Text>}
      />
    </Stack>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ---------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------

function UploadDialog({target, onClose}: {target: Target | null; onClose: () => void}) {
  const t = useTranslations('content');
  const tCommon = useTranslations('common');
  const router = useRouter();

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [state, setState] = useState<ContentActionState>(EMPTY);
  const [pending, startTransition] = useTransition();

  const close = (): void => {
    setFile(null);
    setTitle('');
    setState(EMPTY);
    onClose();
  };

  const submit = (): void => {
    if (!file || !target) return;
    const formData = new FormData();
    formData.append('file', file);
    formData.append('slot', target.slot);
    formData.append('title', title);
    formData.append(target.owner === 'chapter' ? 'chapterId' : 'conceptId', target.ownerId);

    startTransition(async () => {
      const result = await postFile('/api/content/upload', formData);
      setState(result);
      if (result.ok) {
        close();
        router.refresh();
      }
    });
  };

  return (
    <Dialog
      isOpen={target !== null}
      onOpenChange={(open) => (open ? undefined : close())}
      purpose="form"
    >
      <Stack gap={4} padding={1}>
        <Heading level={3}>{target?.replacing ? t('replaceTitle') : t('uploadTitle')}</Heading>
        <Text color="secondary">{target?.ownerLabel}</Text>
        {target?.replacing ? (
          <Text color="secondary" type="supporting">
            {t('replaceNote')}
          </Text>
        ) : null}

        <FileInput
          label={t('fileLabel')}
          mode="dropzone"
          accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
          value={file}
          onChange={(value) => setFile(Array.isArray(value) ? (value[0] ?? null) : value)}
          status={state.ok === false ? {type: 'error', message: state.message} : undefined}
        />
        <TextInput
          label={t('titleLabel')}
          description={t('titleHint')}
          value={title}
          onChange={setTitle}
          width="100%"
        />

        <HStack gap={2} justify="end">
          <Button variant="secondary" label={tCommon('cancel')} onClick={close} />
          <Button
            variant="primary"
            label={pending ? tCommon('submitting') : t('uploadConfirm')}
            isDisabled={!file || pending}
            onClick={submit}
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}

function BulkDialog({
  isOpen,
  versionId,
  onClose,
}: {
  isOpen: boolean;
  versionId: string;
  onClose: () => void;
}) {
  const t = useTranslations('content');
  const tCommon = useTranslations('common');
  const router = useRouter();

  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<ContentActionState>(EMPTY);
  const [pending, startTransition] = useTransition();

  const submit = (): void => {
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    formData.append('versionId', versionId);

    startTransition(async () => {
      const result = await postFile('/api/content/bulk', formData);
      setState(result);
      if (result.ok) router.refresh();
    });
  };

  const report = state.report;

  return (
    <Dialog isOpen={isOpen} onOpenChange={(open) => (open ? undefined : onClose())} purpose="form">
      <Stack gap={4} padding={1}>
        <Heading level={3}>{t('bulkTitle')}</Heading>
        <Text color="secondary">{t('bulkBody')}</Text>
        <Text type="code">{t('bulkExample')}</Text>

        <FileInput
          label={t('bulkFileLabel')}
          mode="dropzone"
          accept=".zip,application/zip"
          value={file}
          onChange={(value) => setFile(Array.isArray(value) ? (value[0] ?? null) : value)}
          status={state.ok === false ? {type: 'error', message: state.message} : undefined}
        />

        {report ? (
          <Stack gap={2}>
            <Text weight="semibold">
              {t('bulkResult', {
                uploaded: report.uploaded,
                replaced: report.replaced,
                skipped: report.skipped,
              })}
            </Text>
            <Stack gap={1} className={styles.reportList}>
              {report.entries
                .filter((entry) => entry.outcome === 'skipped')
                .map((entry) => (
                  <Stack as="span" key={entry.fileName} className={styles.errorText}>
                    <Text color="inherit" type="supporting">
                      {entry.fileName} — {entry.reason}
                    </Text>
                  </Stack>
                ))}
            </Stack>
          </Stack>
        ) : null}

        <HStack gap={2} justify="end">
          <Button variant="secondary" label={tCommon('cancel')} onClick={onClose} />
          <Button
            variant="primary"
            label={pending ? tCommon('submitting') : t('bulkConfirm')}
            isDisabled={!file || pending}
            onClick={submit}
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}
