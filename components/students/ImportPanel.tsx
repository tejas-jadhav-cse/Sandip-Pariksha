'use client';

import {useEffect, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Dialog} from '@astryxdesign/core/Dialog';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Step, Stepper} from '@astryxdesign/core/Stepper';
import {Table, pixel} from '@astryxdesign/core/Table';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Text} from '@astryxdesign/core/Text';
import {type ActionState, confirmImport, uploadStudentFile} from '@/app/f/students/actions';
import {PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';
import type {ImportErrorView, ImportView} from './types';
import {useLeaveWarning, useStudentError} from './useStudentAction';

/**
 * The import stepper — design/FacultyStudents.dc.html.
 *
 * 1 Upload · 2 Check rows · 3 Confirm and issue passwords. Step 2 is the whole
 * point: nothing is created until a teacher has seen the counts and the rows
 * that will not import, with the row number Excel shows so they can go and fix
 * them (spec §13.5).
 */

const EMPTY: ActionState = {ok: true};

export function ImportDialog({isOpen, onClose}: {isOpen: boolean; onClose: () => void}) {
  const t = useTranslations('students');
  const tCommon = useTranslations('common');
  const router = useRouter();

  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<ActionState>(EMPTY);
  const [pending, startTransition] = useTransition();
  const errorText = useStudentError();

  useEffect(() => {
    if (isOpen) setState(EMPTY);
  }, [isOpen]);

  const upload = (): void => {
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);

    startTransition(async () => {
      let result: ActionState;
      try {
        result = await uploadStudentFile(EMPTY, formData);
      } catch {
        result = {ok: false, error: 'failed'};
      }
      setState(result);
      if (result.ok && result.importJobId) {
        setFile(null);
        onClose();
        router.push(`/f/students?import=${result.importJobId}`);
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
          status={state.ok === false ? {type: 'error', message: errorText(state)} : undefined}
        />

        <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
          <Button variant="ghost" href="/api/templates/students" label={t('downloadTemplate')} />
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
  const t = useTranslations('students');
  const router = useRouter();

  const [updateExisting, setUpdateExisting] = useState(false);
  const [state, setState] = useState<ActionState>(EMPTY);
  const [pending, startTransition] = useTransition();
  const [reopen, setReopen] = useState(false);
  const [slipsTaken, setSlipsTaken] = useState(false);
  const errorText = useStudentError();

  // The new passwords exist only behind the slip link until it is used.
  useLeaveWarning(Boolean(state.slipToken) && !slipsTaken);

  if (!job) return null;

  const done = state.ok && state.count !== undefined;
  const willImport = job.ready + (updateExisting ? job.existing : 0);

  const confirm = (): void => {
    const formData = new FormData();
    formData.append('jobId', job.id);
    if (updateExisting) formData.append('updateExisting', 'on');

    startTransition(async () => {
      try {
        setState(await confirmImport(EMPTY, formData));
      } catch {
        setState({ok: false, error: 'failed'});
      }
      router.refresh();
    });
  };

  const errorColumns = [
    {key: 'rowNumber', header: t('columnRow'), width: pixel(70)},
    {
      key: 'prn',
      header: t('columnPrn'),
      width: pixel(150),
      renderCell: (row: ImportErrorView) => (
        <Text type="code" display="block">
          {row.prn ?? '—'}
        </Text>
      ),
    },
    {
      key: 'fullName',
      header: t('columnName'),
      width: pixel(180),
      renderCell: (row: ImportErrorView) => <Text>{row.fullName ?? '—'}</Text>,
    },
    {
      key: 'problem',
      header: t('columnProblem'),
      renderCell: (row: ImportErrorView) => <Text>{row.problem}</Text>,
    },
  ];

  return (
    <PageSection
      title={t('importHeading', {file: job.fileName})}
      actions={
        <Stepper activeStep={done ? 2 : 1} density="compact">
          <Step step={0} label={t('step1')} />
          <Step step={1} label={t('step2')} />
          <Step step={2} label={t('step3')} />
        </Stepper>
      }
    >
      <Grid columns={{minWidth: 180, max: 4}} gap={4}>
        <StatTile value={job.totalRows} label={t('tileRows')} />
        <StatTile value={job.ready} label={t('tileReady')} />
        <StatTile
          value={job.errors.length}
          label={t('tileErrors')}
          // Error-toned when there is anything to fix (spec §5.4).
          media={
            job.errors.length > 0 ? (
              <StatusDot variant="error" label={t('tileErrorsNote')} />
            ) : undefined
          }
          hint={job.errors.length > 0 ? t('tileErrorsNote') : undefined}
        />
        <StatTile value={job.existing} label={t('tileExisting')} />
      </Grid>

      {job.missingColumns.length > 0 ? (
        <Banner
          status="error"
          collapsible={false}
          title={t('missingColumns', {columns: job.missingColumns.join(', ')})}
        />
      ) : null}
      {job.unknownColumns.length > 0 ? (
        <Text color="secondary" type="supporting">
          {t('unknownColumns', {columns: job.unknownColumns.join(', ')})}
        </Text>
      ) : null}
      {job.newBatches.length > 0 ? (
        <Text color="secondary" type="supporting">
          {t('newBatches', {batches: job.newBatches.join(', ')})}
        </Text>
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
          <Text>{t('importDone', {count: state.count ?? 0})}</Text>
          {state.slipToken ? (
            <HStack gap={2} wrap="wrap">
              <Button
                variant="primary"
                href={`/api/students/slips/${state.slipToken}`}
                label={t('printSlipsFor', {count: state.count ?? 0})}
                onClick={() => setSlipsTaken(true)}
              />
              <Button
                variant="secondary"
                href={`/api/students/slips/${state.slipToken}?format=list`}
                label={t('downloadList')}
                onClick={() => setSlipsTaken(true)}
              />
            </HStack>
          ) : null}
          <Text color="secondary" type="supporting">
            {t('slipsOnce')}
          </Text>
          <HStack gap={2}>
            <Button
              variant="secondary"
              label={t('importAnother')}
              onClick={() => setReopen(true)}
            />
            <Button variant="ghost" label={t('importClose')} href="/f/students" />
          </HStack>
        </Stack>
      ) : (
        <Stack gap={3}>
          {job.existing > 0 ? (
            <CheckboxInput
              label={t('updateExisting', {count: job.existing})}
              value={updateExisting}
              onChange={setUpdateExisting}
            />
          ) : null}
          {state.ok === false ? (
            <Banner status="error" collapsible={false} title={errorText(state)} />
          ) : null}
          <HStack gap={2} hAlign="end" wrap="wrap">
            <Button
              variant="secondary"
              label={t('uploadFixedFile')}
              onClick={() => setReopen(true)}
            />
            <Button
              variant="primary"
              label={
                job.errors.length > 0
                  ? t('skipAndImport', {skip: job.errors.length, count: willImport})
                  : t('importConfirm', {count: willImport})
              }
              isLoading={pending}
              isDisabled={pending || willImport === 0}
              onClick={confirm}
            />
          </HStack>
        </Stack>
      )}

      <ImportDialog isOpen={reopen} onClose={() => setReopen(false)} />
    </PageSection>
  );
}
