'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Switch} from '@astryxdesign/core/Switch';
import {Table, pixel} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {
  type SyllabusActionState,
  activateVersionAction,
  createDraftVersion,
  setStandardLiveAction,
  uploadSyllabusFile,
} from '@/app/sa/(admin)/syllabus/actions';
import {BlueprintEditor} from './BlueprintEditor';
import styles from './SyllabusAdminScreen.module.css';
import type {
  BlueprintEditorView,
  StreamCardView,
  SyllabusErrorView,
  SyllabusImportView,
  VersionView,
} from './types';

/**
 * Syllabus and blueprints — design/AdminDashboard.dc.html, spec §12.4.
 *
 * The page is four things stacked: what the system knows right now, a card per
 * stream with the "Coming soon" switch, the versions a syllabus has been
 * through, and the blueprint matrix.
 *
 * The design's four tiles are system-health figures that belong to the `/sa`
 * overview. The row is kept — it is the shape of the page — but filled with
 * what this screen is about: the active version and what it contains.
 */

const EMPTY: SyllabusActionState = {ok: true};

export function SyllabusAdminScreen({
  streams,
  versions,
  blueprints,
  importJob,
}: {
  streams: StreamCardView[];
  versions: VersionView[];
  blueprints: BlueprintEditorView[];
  importJob: SyllabusImportView | null;
}) {
  const t = useTranslations('syllabusAdmin');
  const [isUploading, setUploading] = useState(false);

  const live = streams.filter((stream) => stream.standardIsLive);
  const activeLabels = [
    ...new Set(streams.map((stream) => stream.activeVersionLabel).filter(Boolean)),
  ];

  return (
    <Stack gap={5} className={styles.page}>
      <HStack justify="between" vAlign="center" wrap="wrap" gap={3}>
        <Stack gap={0}>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('subtitle')}</Text>
        </Stack>
        <HStack gap={2} wrap="wrap">
          <Button variant="ghost" href="/api/templates/syllabus" label={t('downloadTemplate')} />
          <Button
            variant="primary"
            size="lg"
            label={t('import')}
            onClick={() => setUploading(true)}
          />
        </HStack>
      </HStack>

      <Stack className={styles.tiles}>
        <Tile
          label={t('tileActiveVersion')}
          value={activeLabels.length > 0 ? activeLabels.join(' · ') : t('tileNone')}
          isLive={activeLabels.length > 0}
        />
        <Tile
          label={t('tileLiveStandards')}
          value={
            live.length > 0
              ? t('tileStandardList', {
                  list: [...new Set(live.map((stream) => stream.standardNumber))].join(', '),
                })
              : t('tileNone')
          }
          isLive={live.length > 0}
        />
        <Tile
          label={t('tileConcepts')}
          value={String(streams.reduce((total, stream) => total + stream.concepts, 0))}
          isLive={streams.some((stream) => stream.concepts > 0)}
        />
        <Tile
          label={t('tileQuestions')}
          value={String(streams.reduce((total, stream) => total + stream.approvedQuestions, 0))}
          isLive={streams.some((stream) => stream.approvedQuestions > 0)}
        />
      </Stack>

      {importJob ? <ImportReview job={importJob} /> : null}

      <Stack className={styles.streamCards}>
        {streams.map((stream) => (
          <StreamCard key={stream.streamId} stream={stream} />
        ))}
      </Stack>

      <VersionsCard versions={versions} />

      <BlueprintEditor blueprints={blueprints} />

      <UploadDialog isOpen={isUploading} onClose={() => setUploading(false)} />
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Tiles and stream cards
// ---------------------------------------------------------------------------

function Tile({label, value, isLive}: {label: string; value: string; isLive: boolean}) {
  return (
    <Card padding={4}>
      <HStack gap={3} vAlign="center">
        <Stack as="span" className={`${styles.dot} ${isLive ? styles.dotLive : styles.dotIdle}`} />
        <Stack gap={0}>
          <Text color="secondary" type="supporting" weight="semibold" display="block">
            {label}
          </Text>
          <Text weight="semibold" display="block">
            {value}
          </Text>
        </Stack>
      </HStack>
    </Card>
  );
}

function StreamCard({stream}: {stream: StreamCardView}) {
  const t = useTranslations('syllabusAdmin');
  const router = useRouter();
  const [state, setState] = useState<SyllabusActionState>(EMPTY);
  const [pending, startTransition] = useTransition();

  const toggle = (next: boolean): void => {
    const formData = new FormData();
    formData.append('standard', String(stream.standardNumber));
    formData.append('isLive', String(next));

    startTransition(async () => {
      const result = await setStandardLiveAction(EMPTY, formData);
      setState(result);
      if (result.ok) router.refresh();
    });
  };

  const description = stream.activeVersionLabel
    ? t('streamCounts', {
        chapters: stream.chapters,
        concepts: stream.concepts,
        questions: stream.approvedQuestions,
        subject: stream.boardSubjectCode ?? '—',
      })
    : t('streamNoVersion');

  return (
    <Card padding={5}>
      <Stack gap={3}>
        <HStack justify="between" vAlign="center" gap={2}>
          <Heading level={2}>{stream.streamName}</Heading>
          {stream.standardIsLive && stream.activeVersionLabel ? (
            <Badge variant="green" label={t('badgeActive', {label: stream.activeVersionLabel})} />
          ) : (
            <Stack as="span" className={styles.comingSoon}>
              <Badge variant="neutral" label={t('badgeComingSoon')} />
            </Stack>
          )}
        </HStack>

        <Text color="secondary">{description}</Text>

        <Switch
          label={t('visibleToStudents')}
          description={
            stream.siblingNames.length > 0
              ? t('sharedSwitch', {
                  standard: stream.standardNumber,
                  siblings: stream.siblingNames.join(', '),
                })
              : t('ownSwitch', {standard: stream.standardNumber})
          }
          labelPosition="start"
          labelSpacing="spread"
          value={stream.standardIsLive}
          isDisabled={pending}
          onChange={toggle}
          status={
            state.ok === false && state.message
              ? {type: 'error', message: state.message}
              : undefined
          }
        />
      </Stack>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

function VersionsCard({versions}: {versions: VersionView[]}) {
  const t = useTranslations('syllabusAdmin');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const [state, setState] = useState<SyllabusActionState>(EMPTY);
  const [pending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState<VersionView | null>(null);

  const activate = (version: VersionView): void => {
    const formData = new FormData();
    formData.append('versionId', version.id);

    startTransition(async () => {
      const result = await activateVersionAction(EMPTY, formData);
      setState(result);
      setConfirming(null);
      if (result.ok) router.refresh();
    });
  };

  const columns = [
    {key: 'label', header: t('columnVersion'), width: pixel(140)},
    {
      key: 'standardNumber',
      header: t('columnStandard'),
      width: pixel(110),
      renderCell: (row: VersionView) => (
        <Text>{t('standardName', {standard: row.standardNumber})}</Text>
      ),
    },
    {
      key: 'status',
      header: t('columnStatus'),
      width: pixel(130),
      renderCell: (row: VersionView) =>
        row.status === 'ACTIVE' ? (
          <Badge variant="green" label={t('statusActive')} />
        ) : row.status === 'DRAFT' ? (
          <Badge variant="yellow" label={t('statusDraft')} />
        ) : (
          <Badge variant="neutral" label={t('statusRetired')} />
        ),
    },
    {
      key: 'contents',
      header: t('columnContents'),
      renderCell: (row: VersionView) => (
        <Text color="secondary">
          {t('versionCounts', {
            chapters: row.chapters,
            topics: row.topics,
            concepts: row.concepts,
          })}
        </Text>
      ),
    },
    {
      key: 'actions',
      header: '',
      width: pixel(140),
      renderCell: (row: VersionView) =>
        row.status === 'DRAFT' ? (
          <Button
            variant="secondary"
            size="sm"
            label={t('activate')}
            isDisabled={pending}
            onClick={() => setConfirming(row)}
          />
        ) : null,
    },
  ];

  return (
    <Card padding={0}>
      <Stack gap={0}>
        <Stack gap={1} padding={5}>
          <Heading level={2}>{t('versionsTitle')}</Heading>
          <Text color="secondary" type="supporting">
            {t('versionsSubtitle')}
          </Text>
          {state.ok === false && state.message ? (
            <Stack as="span" className={styles.errorText}>
              <Text color="inherit">{state.message}</Text>
            </Stack>
          ) : null}
        </Stack>

        <Table
          data={versions}
          columns={columns}
          idKey="id"
          density="compact"
          hasHover
          emptyState={<Text color="secondary">{t('versionsNone')}</Text>}
        />
      </Stack>

      <Dialog
        isOpen={confirming !== null}
        onOpenChange={(open) => (open ? undefined : setConfirming(null))}
        purpose="form"
      >
        <Stack gap={4} padding={1}>
          <Heading level={3}>{t('activateTitle')}</Heading>
          <Text>
            {t('activateBody', {
              label: confirming?.label ?? '',
              standard: confirming?.standardNumber ?? 0,
            })}
          </Text>
          <HStack gap={2} justify="end">
            <Button
              variant="secondary"
              label={tCommon('cancel')}
              onClick={() => setConfirming(null)}
            />
            <Button
              variant="primary"
              label={t('activate')}
              isDisabled={pending}
              onClick={() => confirming && activate(confirming)}
            />
          </HStack>
        </Stack>
      </Dialog>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

function UploadDialog({isOpen, onClose}: {isOpen: boolean; onClose: () => void}) {
  const t = useTranslations('syllabusAdmin');
  const tCommon = useTranslations('common');
  const router = useRouter();

  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<SyllabusActionState>(EMPTY);
  const [pending, startTransition] = useTransition();

  const upload = (): void => {
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);

    startTransition(async () => {
      const result = await uploadSyllabusFile(EMPTY, formData);
      setState(result);
      if (result.ok && result.importJobId) {
        setFile(null);
        onClose();
        router.push(`/sa/syllabus?import=${result.importJobId}`);
      }
    });
  };

  return (
    <Dialog isOpen={isOpen} onOpenChange={(open) => (open ? undefined : onClose())} purpose="form">
      <Stack gap={4} padding={1}>
        <Heading level={3}>{t('importTitle')}</Heading>
        <Text color="secondary">{t('importBody')}</Text>

        <FileInput
          label={t('importFileLabel')}
          mode="dropzone"
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          value={file}
          onChange={(value) => setFile(Array.isArray(value) ? (value[0] ?? null) : value)}
          status={state.ok === false ? {type: 'error', message: state.message} : undefined}
        />

        <HStack gap={2} justify="between" wrap="wrap">
          <Button variant="ghost" href="/api/templates/syllabus" label={t('downloadTemplate')} />
          <HStack gap={2}>
            <Button variant="secondary" label={tCommon('cancel')} onClick={onClose} />
            <Button
              variant="primary"
              label={pending ? t('uploading') : t('importUpload')}
              isDisabled={!file || pending}
              onClick={upload}
            />
          </HStack>
        </HStack>
      </Stack>
    </Dialog>
  );
}

function ImportReview({job}: {job: SyllabusImportView}) {
  const t = useTranslations('syllabusAdmin');
  const router = useRouter();

  const [label, setLabel] = useState(job.suggestedLabel);
  const [state, setState] = useState<SyllabusActionState>(EMPTY);
  const [pending, startTransition] = useTransition();

  const done = state.ok && state.versionId !== undefined;

  const create = (): void => {
    const formData = new FormData();
    formData.append('jobId', job.id);
    formData.append('label', label);

    startTransition(async () => {
      setState(await createDraftVersion(EMPTY, formData));
      router.refresh();
    });
  };

  const errorColumns = [
    {key: 'rowNumber', header: t('columnRow'), width: pixel(70)},
    {
      key: 'conceptNo',
      header: t('columnConceptNo'),
      width: pixel(110),
      renderCell: (row: SyllabusErrorView) => (
        <Text type="code" display="block">
          {row.conceptNo ?? '—'}
        </Text>
      ),
    },
    {
      key: 'conceptName',
      header: t('columnConcept'),
      width: pixel(200),
      renderCell: (row: SyllabusErrorView) => <Text>{row.conceptName ?? '—'}</Text>,
    },
    {
      key: 'problem',
      header: t('columnProblem'),
      renderCell: (row: SyllabusErrorView) => (
        <Stack as="span" className={styles.errorText}>
          <Text color="inherit">{row.problem}</Text>
        </Stack>
      ),
    },
  ];

  const chapterColumns = [
    {key: 'code', header: t('columnCode'), width: pixel(120)},
    {key: 'name', header: t('columnChapter')},
    {
      key: 'topics',
      header: t('columnTopics'),
      width: pixel(90),
      renderCell: (row: {topics: number}) => <Text>{row.topics}</Text>,
    },
    {
      key: 'concepts',
      header: t('columnConcepts'),
      width: pixel(100),
      renderCell: (row: {concepts: number}) => <Text>{row.concepts}</Text>,
    },
  ];

  return (
    <Card padding={5}>
      <Stack gap={4}>
        <Heading level={2}>{t('reviewHeading', {file: job.fileName})}</Heading>

        <Stack className={styles.tiles}>
          <CountTile value={job.totalRows} label={t('tileRows')} />
          <CountTile value={job.chapters} label={t('tileChapters')} tone="green" />
          <CountTile value={job.concepts} label={t('tileConceptsFound')} tone="green" />
          <CountTile value={job.errors.length} label={t('tileErrors')} tone="red" />
        </Stack>

        {job.missingColumns.length > 0 ? (
          <Stack as="span" className={styles.errorText}>
            <Text color="inherit">
              {t('missingColumns', {columns: job.missingColumns.join(', ')})}
            </Text>
          </Stack>
        ) : null}

        {job.reviewChapters.length > 0 ? (
          <Stack className={styles.reviewList}>
            <Table
              data={job.reviewChapters}
              columns={chapterColumns}
              idKey="code"
              density="compact"
            />
          </Stack>
        ) : null}

        {job.errors.length > 0 ? (
          <Table data={job.errors} columns={errorColumns} idKey="rowNumber" density="compact" />
        ) : null}

        {done ? (
          <Stack gap={3}>
            <Text>{t('draftCreated', {label, count: state.count ?? 0})}</Text>
            <HStack gap={2}>
              <Button variant="secondary" label={t('reviewClose')} href="/sa/syllabus" />
            </HStack>
          </Stack>
        ) : (
          <Stack gap={3}>
            <HStack gap={3} vAlign="end" wrap="wrap">
              <TextInput
                label={t('versionLabel')}
                description={t('versionLabelHint', {
                  standard: job.standard ?? 12,
                  taken: job.takenLabels.join(', ') || t('none'),
                })}
                value={label}
                onChange={setLabel}
                width={240}
              />
              <Button
                variant="primary"
                label={pending ? t('creating') : t('createDraft', {count: job.concepts})}
                isDisabled={pending || job.concepts === 0 || label.trim() === ''}
                onClick={create}
              />
            </HStack>
            {state.ok === false && state.message ? (
              <Stack as="span" className={styles.errorText}>
                <Text color="inherit">{state.message}</Text>
              </Stack>
            ) : null}
            <Text color="secondary" type="supporting">
              {t('draftNote')}
            </Text>
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

function CountTile({value, label, tone}: {value: number; label: string; tone?: 'green' | 'red'}) {
  return (
    <Card variant={tone === 'green' ? 'green' : tone === 'red' ? 'red' : 'muted'} padding={3}>
      <Stack gap={0}>
        <Text size="2xl" weight="semibold" display="block">
          {value}
        </Text>
        <Text color="secondary" type="supporting" display="block">
          {label}
        </Text>
      </Stack>
    </Card>
  );
}
