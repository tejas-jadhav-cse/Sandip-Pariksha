'use client';

import {useEffect, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {useToast} from '@astryxdesign/core/Toast';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {TextInput} from '@astryxdesign/core/TextInput';
import {type ActionState, addStudentAction} from '@/app/f/students/actions';
import type {FilterOptions} from './types';
import {useStudentError} from './useStudentAction';

/**
 * One student at a time — the late admission the ERP export missed.
 *
 * The password is issued the same way as an import's: generated, hashed, and
 * printable once from the slip panel (spec §13.6).
 */
const EMPTY: ActionState = {ok: true};

export function AddStudentDialog({
  isOpen,
  options,
  onClose,
  onDone,
}: {
  isOpen: boolean;
  options: FilterOptions;
  onClose: () => void;
  onDone: (result: ActionState) => void;
}) {
  const t = useTranslations('students');
  const tCommon = useTranslations('common');

  const [prn, setPrn] = useState('');
  const [fullName, setFullName] = useState('');
  const [streamCode, setStreamCode] = useState<string | null>(options.streams[0]?.code ?? null);
  const [division, setDivision] = useState('');
  const [rollNo, setRollNo] = useState('');
  const [academicYear, setAcademicYear] = useState<string | null>(
    options.academicYears[0]?.label ?? null,
  );
  const [state, setState] = useState<ActionState>(EMPTY);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const showToast = useToast();
  const errorText = useStudentError();

  // A dialog opened again starts clean, not on the last attempt's error.
  useEffect(() => {
    if (isOpen) setState(EMPTY);
  }, [isOpen]);

  const submit = (): void => {
    const formData = new FormData();
    formData.append('prn', prn);
    formData.append('fullName', fullName);
    formData.append('streamCode', streamCode ?? '');
    formData.append('division', division);
    formData.append('rollNo', rollNo);
    formData.append('academicYearLabel', academicYear ?? '');

    startTransition(async () => {
      let result: ActionState;
      try {
        result = await addStudentAction(EMPTY, formData);
      } catch {
        result = {ok: false, error: 'failed'};
      }
      setState(result);
      if (result.ok) {
        setPrn('');
        setFullName('');
        setDivision('');
        setRollNo('');
        showToast({body: t('toast.added', {name: String(result.values?.name ?? '')})});
        onDone(result);
        router.refresh();
      }
    });
  };

  return (
    <Dialog isOpen={isOpen} onOpenChange={(open) => (open ? undefined : onClose())} purpose="form">
      <Stack gap={4} padding={1}>
        <Heading level={3}>{t('addStudent')}</Heading>

        <TextInput
          label={t('columnPrn')}
          description={t('prnIsLogin')}
          value={prn}
          onChange={setPrn}
          width="100%"
          isRequired
        />
        <TextInput
          label={t('columnName')}
          value={fullName}
          onChange={setFullName}
          width="100%"
          isRequired
        />
        <HStack gap={2} wrap="wrap">
          <Selector
            label={t('filterStream')}
            hasClear
            value={streamCode}
            onChange={setStreamCode}
            options={options.streams.map((item) => ({value: item.code, label: item.name}))}
            width={200}
          />
          <TextInput
            label={t('filterDivision')}
            value={division}
            onChange={setDivision}
            width={110}
            isRequired
          />
          <TextInput label={t('rollNo')} value={rollNo} onChange={setRollNo} width={110} />
        </HStack>
        <Selector
          label={t('academicYear')}
          hasClear
          value={academicYear}
          onChange={setAcademicYear}
          options={options.academicYears.map((year) => ({value: year.label, label: year.label}))}
          width="100%"
        />

        {/* Beside the form it is about: the dialog covers the page. */}
        {state.ok === false ? (
          <Banner status="error" collapsible={false} title={errorText(state)} />
        ) : null}

        <HStack gap={2} justify="end">
          <Button variant="secondary" label={tCommon('cancel')} onClick={onClose} />
          <Button
            variant="primary"
            label={t('addStudent')}
            isLoading={pending}
            isDisabled={
              pending ||
              prn.trim() === '' ||
              fullName.trim() === '' ||
              !streamCode ||
              division.trim() === '' ||
              !academicYear
            }
            onClick={submit}
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}
