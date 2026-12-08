'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Dialog} from '@astryxdesign/core/Dialog';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Step, Stepper} from '@astryxdesign/core/Stepper';
import {Table, pixel} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {type ActionState, confirmImport, uploadStudentFile} from '@/app/f/students/actions';
import styles from './StudentsScreen.module.css';
import type {ImportErrorView, ImportView} from './types';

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

  const upload = (): void => {
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);

    startTransition(async () => {
      const result = await uploadStudentFile(EMPTY, formData);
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
          status={state.ok === false ? {type: 'error', message: state.message} : undefined}
        />

        <HStack gap={2} justify="between" vAlign="center" wrap="wrap">
          <Button variant="ghost" href="/api/templates/students" label={t('downloadTemplate')} />
          <HStack gap={2}>
            <Button variant="secondary" label={tCommon('cancel')} onClick={onClose} />
            <Button
              variant="primary"
              label={pending ? tCommon('submitting') : t('importUpload')}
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

  if (!job) return null;

  const done = state.ok && state.count !== undefined;
  const willImport = job.ready + (updateExisting ? job.existing : 0);

  const confirm = (): void => {
    const formData = new FormData();
    formData.append('jobId', job.id);
    if (updateExisting) formData.append('updateExisting', 'on');

    startTransition(async () => {
      setState(await confirmImport(EMPTY, formData));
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
      renderCell: (row: ImportErrorView) => (
        <Stack as="span" className={styles.errorText}>
          <Text color="inherit">{row.problem}</Text>
        </Stack>
      ),
    },
  ];

  return (
    <Card padding={5}>
      <Stack gap={4}>
        <HStack justify="between" vAlign="center" wrap="wrap" gap={3}>
          <Heading level={2}>{t('importHeading', {file: job.fileName})}</Heading>
          <Stepper activeStep={done ? 2 : 1} density="compact">
            <Step step={0} label={t('step1')} />
            <Step step={1} label={t('step2')} />
            <Step step={2} label={t('step3')} />
          </Stepper>
        </HStack>

        <Stack className={styles.tiles}>
          <Tile value={job.totalRows} label={t('tileRows')} />
          <Tile value={job.ready} label={t('tileReady')} tone="green" />
          <Tile value={job.errors.length} label={t('tileErrors')} tone="red" />
          <Tile value={job.existing} label={t('tileExisting')} />
        </Stack>

        {job.missingColumns.length > 0 ? (
          <Stack as="span" className={styles.errorText}>
            <Text color="inherit">
              {t('missingColumns', {columns: job.missingColumns.join(', ')})}
            </Text>
          </Stack>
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
          <Table data={job.errors} columns={errorColumns} idKey="rowNumber" density="compact" />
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
                />
                <Button
                  variant="secondary"
                  href={`/api/students/slips/${state.slipToken}?format=list`}
                  label={t('downloadList')}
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
            {state.ok === false && state.message ? (
              <Stack as="span" className={styles.errorText}>
                <Text color="inherit">{state.message}</Text>
              </Stack>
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
                    ? t('skipAndImport', {skip: job.errors.length, count: willImport})
                    : t('importConfirm', {count: willImport})
                }
                isDisabled={pending || willImport === 0}
                onClick={confirm}
              />
            </HStack>
          </Stack>
        )}
      </Stack>

      <ImportDialog isOpen={reopen} onClose={() => setReopen(false)} />
    </Card>
  );
}

function Tile({value, label, tone}: {value: number; label: string; tone?: 'green' | 'red'}) {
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
