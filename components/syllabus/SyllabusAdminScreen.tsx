'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {StatusDot} from '@astryxdesign/core/StatusDot';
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
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';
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
 *
 * On the Astryx page frame (D-137): the import in the header, tiles and
 * sections below.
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
    <PageFrame
      width="wide"
      title={t('title')}
      subtitle={t('subtitle')}
      actions={
        <>
          <Button
            variant="secondary"
            href="/api/templates/syllabus"
            label={t('downloadTemplate')}
          />
          <Button variant="primary" label={t('import')} onClick={() => setUploading(true)} />
        </>
      }
    >
      <Grid columns={{minWidth: 220, max: 4}} gap={4}>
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
      </Grid>

      {importJob ? <ImportReview job={importJob} /> : null}

      <Grid columns={{minWidth: 300, max: 3}} gap={4}>
        {streams.map((stream) => (
          <StreamCard key={stream.streamId} stream={stream} />
        ))}
      </Grid>

      <VersionsCard versions={versions} />

      <BlueprintEditor blueprints={blueprints} />

      <UploadDialog isOpen={isUploading} onClose={() => setUploading(false)} />
    </PageFrame>
  );
}

// ---------------------------------------------------------------------------
// Tiles and stream cards
// ---------------------------------------------------------------------------

function Tile({label, value, isLive}: {label: string; value: string; isLive: boolean}) {
  return (
    <StatTile
      label={label}
      value={value}
      media={<StatusDot variant={isLive ? 'success' : 'neutral'} label={value} />}
    />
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
        <HStack hAlign="between" vAlign="center" gap={2}>
          <Heading level={3}>{stream.streamName}</Heading>
          {stream.standardIsLive && stream.activeVersionLabel ? (
            <Badge variant="green" label={t('badgeActive', {label: stream.activeVersionLabel})} />
          ) : (
            <Badge variant="neutral" label={t('badgeComingSoon')} />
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
    <PageSection title={t('versionsTitle')} description={t('versionsSubtitle')}>
      {state.ok === false && state.message ? (
        <Banner status="error" collapsible={false} title={state.message} />
      ) : null}

      <Card padding={0}>
        <Table
          data={versions}
          columns={columns}
          idKey="id"
          density="compact"
          dividers="rows"
          hasHover
          emptyState={<Text color="secondary">{t('versionsNone')}</Text>}
        />
      </Card>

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
          <HStack gap={2} hAlign="end">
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
    </PageSection>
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

        <HStack gap={2} hAlign="between" wrap="wrap">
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
      renderCell: (row: SyllabusErrorView) => <Text>{row.problem}</Text>,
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
    <PageSection title={t('reviewHeading', {file: job.fileName})}>
      <Grid columns={{minWidth: 180, max: 4}} gap={4}>
        <StatTile value={job.totalRows} label={t('tileRows')} />
        <StatTile value={job.chapters} label={t('tileChapters')} />
        <StatTile value={job.concepts} label={t('tileConceptsFound')} />
        <StatTile value={job.errors.length} label={t('tileErrors')} />
      </Grid>

      {job.missingColumns.length > 0 ? (
        <Banner
          status="error"
          collapsible={false}
          title={t('missingColumns', {columns: job.missingColumns.join(', ')})}
        />
      ) : null}

      {job.reviewChapters.length > 0 ? (
        <Card padding={0}>
          <Stack className={styles.reviewList}>
            <Table
              data={job.reviewChapters}
              columns={chapterColumns}
              idKey="code"
              density="compact"
              dividers="rows"
            />
          </Stack>
        </Card>
      ) : null}

      {job.errors.length > 0 ? (
        <Card padding={0}>
          <Table
            data={job.errors}
            columns={errorColumns}
            idKey="rowNumber"
            density="compact"
            dividers="rows"
          />
        </Card>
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
            <Banner status="error" collapsible={false} title={state.message} />
          ) : null}
          <Text color="secondary" type="supporting">
            {t('draftNote')}
          </Text>
        </Stack>
      )}
    </PageSection>
  );
}
