'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Step, Stepper} from '@astryxdesign/core/Stepper';
import {Table, pixel, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {type QuestionActionState, confirmQuestionImport} from '@/app/f/questions/actions';
import {useQuestionError} from './useQuestionError';
import {PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';
import styles from './QuestionsScreen.module.css';
import type {ImportErrorView, ImportSheetView, ImportView} from './types';

/**
 * Uploading a question workbook, and the review before anything is created
 * (spec §13.2).
 *
 * Step 2 is the point of the whole screen: two hundred questions typed over a
 * weekend, and the three rows that will not import named with the row number
 * Excel shows, so they can be fixed in the file rather than hunted for.
 */

const EMPTY: QuestionActionState = {ok: true};

/** The workbook goes to a route handler, not an action (spec §0.8, D-35). */
async function postFile(formData: FormData): Promise<QuestionActionState & {importJobId?: string}> {
  try {
    const response = await fetch('/api/questions/upload', {method: 'POST', body: formData});
    return (await response.json()) as QuestionActionState & {importJobId?: string};
  } catch {
    return {ok: false, error: 'networkFailed'};
  }
}

export function ImportDialog({isOpen, onClose}: {isOpen: boolean; onClose: () => void}) {
  const t = useTranslations('questions');
  const tCommon = useTranslations('common');
  const router = useRouter();

  const [file, setFile] = useState<File | null>(null);
  const [images, setImages] = useState<File | null>(null);
  const [state, setState] = useState<QuestionActionState>(EMPTY);
  const [pending, startTransition] = useTransition();
  const errorText = useQuestionError();

  const upload = (): void => {
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    if (images) formData.append('images', images);

    startTransition(async () => {
      const result = await postFile(formData);
      setState(result);
      if (result.ok && result.importJobId) {
        setFile(null);
        setImages(null);
        onClose();
        router.push(`/f/questions?import=${result.importJobId}`);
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
          accept=".xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          value={file}
          onChange={(value) => setFile(Array.isArray(value) ? (value[0] ?? null) : value)}
          status={state.ok === false ? {type: 'error', message: errorText(state)} : undefined}
        />

        <FileInput
          label={t('importImagesLabel')}
          description={t('importImagesHint')}
          accept=".zip,application/zip"
          value={images}
          onChange={(value) => setImages(Array.isArray(value) ? (value[0] ?? null) : value)}
        />

        <HStack gap={2} justify="between" vAlign="center" wrap="wrap">
          <Button variant="ghost" href="/api/templates/questions" label={t('downloadTemplate')} />
          <HStack gap={2}>
            <Button variant="secondary" label={tCommon('cancel')} onClick={onClose} />
            <Button
              variant="primary"
              label={t('importUpload')}
              isLoading={pending}
              isDisabled={!file || pending}
              onClick={upload}
            />
          </HStack>
        </HStack>
      </Stack>
    </Dialog>
  );
}

export function ImportPanel({job}: {job: ImportView | null}) {
  const t = useTranslations('questions');
  const router = useRouter();

  const [state, setState] = useState<QuestionActionState>(EMPTY);
  const [pending, startTransition] = useTransition();
  const [reopen, setReopen] = useState(false);
  const errorText = useQuestionError();

  if (!job) return null;

  const done = state.ok && state.count !== undefined;

  const confirm = (): void => {
    const formData = new FormData();
    formData.append('jobId', job.id);

    startTransition(async () => {
      try {
        setState(await confirmQuestionImport(EMPTY, formData));
      } catch {
        setState({ok: false, error: 'failed'});
      }
      router.refresh();
    });
  };

  const sheetColumns = [
    {
      key: 'sheetName',
      header: t('columnSheet'),
      width: pixel(130),
      renderCell: (row: ImportSheetView) => (
        <Text type="code" display="block">
          {row.sheetName}
        </Text>
      ),
    },
    {
      key: 'type',
      header: t('columnType'),
      width: proportional(1),
      renderCell: (row: ImportSheetView) => <Text>{t(`type.${row.type}`)}</Text>,
    },
    {key: 'totalRows', header: t('columnRows'), width: pixel(80)},
    {key: 'ready', header: t('columnReady'), width: pixel(80)},
    {
      key: 'errors',
      header: t('columnErrors'),
      width: pixel(200),
      renderCell: (row: ImportSheetView) =>
        row.missingColumns.length > 0 ? (
          <Stack as="span" className={styles.errorText}>
            <Text color="inherit" type="supporting">
              {t('missingColumns', {columns: row.missingColumns.join(', ')})}
            </Text>
          </Stack>
        ) : row.errors > 0 ? (
          <Stack as="span" className={styles.errorText}>
            <Text color="inherit">{row.errors}</Text>
          </Stack>
        ) : (
          <Text color="secondary">—</Text>
        ),
    },
  ];

  const errorColumns = [
    {
      key: 'sheetName',
      header: t('columnSheet'),
      width: pixel(120),
      renderCell: (row: ImportErrorView) => (
        <Text type="code" display="block">
          {row.sheetName}
        </Text>
      ),
    },
    {key: 'rowNumber', header: t('columnRow'), width: pixel(70)},
    {
      key: 'conceptCode',
      header: t('columnConcept'),
      width: pixel(120),
      renderCell: (row: ImportErrorView) => (
        <Text type="code" display="block">
          {row.conceptCode ?? '—'}
        </Text>
      ),
    },
    {
      key: 'problem',
      header: t('columnProblem'),
      width: proportional(1),
      renderCell: (row: ImportErrorView) => (
        <Stack gap={0}>
          <Stack as="span" className={styles.errorText}>
            <Text color="inherit">{row.problem}</Text>
          </Stack>
          {row.preview ? (
            <Text color="secondary" type="supporting" display="block">
              {row.preview}
            </Text>
          ) : null}
        </Stack>
      ),
    },
  ];

  return (
    <PageSection title={t('importHeading', {file: job.fileName})}>
      <Stack gap={4}>
        {/* Full width under the heading: beside it the step names were cut. */}
        <Stepper activeStep={done ? 2 : 1} density="compact">
          <Step step={0} label={t('step1')} />
          <Step step={1} label={t('step2')} />
          <Step step={2} label={t('step3')} />
        </Stepper>

        <Grid columns={{minWidth: 180, max: 3}} gap={4}>
          <StatTile label={t('tileRows')} value={job.totalRows} />
          <StatTile label={t('tileReady')} value={job.ready} />
          <StatTile label={t('tileErrors')} value={job.errors.length} />
        </Grid>

        <Card padding={0}>
          <Stack className={styles.tableScroll}>
            <Table data={job.sheets} columns={sheetColumns} idKey="sheetName" density="compact" />
          </Stack>
        </Card>

        {job.ignoredSheets.length > 0 ? (
          <Text color="secondary" type="supporting">
            {t('ignoredSheets', {sheets: job.ignoredSheets.join(', ')})}
          </Text>
        ) : null}
        {job.missingImages.length > 0 ? (
          <Stack as="span" className={styles.errorText}>
            <Text color="inherit" type="supporting">
              {t('missingImages', {names: job.missingImages.join(', ')})}
            </Text>
          </Stack>
        ) : null}

        {job.errors.length > 0 ? (
          <Card padding={0}>
            <Stack className={styles.tableScroll}>
              <Table
                data={job.errors}
                columns={errorColumns}
                idKey="key"
                density="compact"
                textOverflow="wrap"
              />
            </Stack>
          </Card>
        ) : null}

        {done ? (
          <Stack gap={3}>
            <Text>{t('importDone', {count: state.count ?? 0})}</Text>
            <HStack gap={2}>
              <Button
                variant="secondary"
                label={t('importAnother')}
                onClick={() => setReopen(true)}
              />
              <Button variant="ghost" label={t('importClose')} href="/f/questions" />
            </HStack>
          </Stack>
        ) : (
          <Stack gap={3}>
            {state.ok === false ? (
              <Banner status="error" collapsible={false} title={errorText(state)} />
            ) : null}
            <HStack gap={2} justify="end" wrap="wrap">
              <Button
                variant="secondary"
                label={t('uploadFixedFile')}
                onClick={() => setReopen(true)}
              />
              <Button
                variant="primary"
                label={
                  job.errors.length > 0
                    ? t('skipAndImport', {skip: job.errors.length, count: job.ready})
                    : t('importConfirm', {count: job.ready})
                }
                isLoading={pending}
                isDisabled={pending || job.ready === 0}
                onClick={confirm}
              />
            </HStack>
          </Stack>
        )}
      </Stack>

      <ImportDialog isOpen={reopen} onClose={() => setReopen(false)} />
    </PageSection>
  );
}
