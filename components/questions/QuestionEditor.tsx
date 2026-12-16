'use client';

import {useEffect, useMemo, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {
  type QuestionActionState,
  deleteQuestionAction,
  saveQuestionAction,
} from '@/app/f/questions/actions';
import {OPTION_LETTERS, QUESTION_TYPES} from '@/lib/questions/definition';
import {ConceptTools} from './ConceptTools';
import {QuestionPreview} from './QuestionPreview';
import styles from './QuestionsScreen.module.css';
import type {
  DifficultyCode,
  FilterOptions,
  QuestionDetailView,
  QuestionTypeCode,
  SourceCode,
} from './types';

/**
 * The single-question editor (spec §12.3).
 *
 * One panel per type, built from the same field list the workbook uses, with
 * the student's view of the question live beside it. Marks are not a field: a
 * question is worth whatever the board gives its section, and the server
 * recomputes it from the blueprint on every save.
 */

const EMPTY: QuestionActionState = {ok: true};

interface FormState {
  id?: string;
  conceptId: string;
  type: QuestionTypeCode;
  body: string;
  /** One per line, in letter order. */
  options: string;
  distractors: string;
  /** FIB/MATCH text, "true"/"false", or letters such as "A,C". */
  answerKey: string;
  acceptedAnswers: string;
  modelAnswer: string;
  markingPoints: string;
  explanation: string;
  difficulty: DifficultyCode;
  source: SourceCode;
  pyqYear: string;
  codeLanguage: string;
}

function blank(conceptId: string): FormState {
  return {
    conceptId,
    type: 'FIB',
    body: '',
    options: '',
    distractors: '',
    answerKey: '',
    acceptedAnswers: '',
    modelAnswer: '',
    markingPoints: '',
    explanation: '',
    difficulty: 'MEDIUM',
    source: 'FACULTY',
    pyqYear: '',
    codeLanguage: 'HTML',
  };
}

/** A stored question as the form holds it — indexes become letters again. */
function fromDetail(detail: QuestionDetailView): FormState {
  return {
    id: detail.id,
    conceptId: detail.conceptId,
    type: detail.type,
    body: detail.body,
    options: (detail.options ?? []).join('\n'),
    distractors: detail.distractors.join('\n'),
    answerKey: answerKeyText(detail),
    acceptedAnswers: detail.acceptedAnswers.join('\n'),
    modelAnswer: detail.modelAnswer ?? '',
    markingPoints: detail.markingPoints.join('\n'),
    explanation: detail.explanation ?? '',
    difficulty: detail.difficulty,
    source: detail.source === 'SAMPLE' ? 'FACULTY' : detail.source,
    pyqYear: detail.pyqYear ?? '',
    codeLanguage: detail.codeLanguage ?? 'HTML',
  };
}

function answerKeyText(detail: QuestionDetailView): string {
  const key = detail.answerKey;
  switch (detail.type) {
    case 'TF':
      return key === true ? 'true' : 'false';
    case 'MCQ1':
      return typeof key === 'number' ? (OPTION_LETTERS[key] ?? '') : '';
    case 'MCQ2':
    case 'MCQ3':
      return Array.isArray(key)
        ? key
            .filter((index): index is number => typeof index === 'number')
            .map((index) => OPTION_LETTERS[index] ?? '?')
            .join(',')
        : '';
    default:
      return typeof key === 'string' ? key : '';
  }
}

export function QuestionEditor({
  detail,
  options,
  defaultConceptId,
  onClose,
}: {
  /** The question being edited, or null for a new one. */
  detail: QuestionDetailView | null;
  options: FilterOptions;
  defaultConceptId: string;
  onClose: () => void;
}) {
  const t = useTranslations('questions');
  const tCommon = useTranslations('common');
  const router = useRouter();

  const [form, setForm] = useState<FormState>(() =>
    detail ? fromDetail(detail) : blank(defaultConceptId),
  );
  const [state, setState] = useState<QuestionActionState>(EMPTY);
  const [pending, startTransition] = useTransition();

  // Reopening the panel on a different row has to reload the fields; the panel
  // itself stays mounted so the aside does not jump.
  useEffect(() => {
    setForm(detail ? fromDetail(detail) : blank(defaultConceptId));
    setState(EMPTY);
  }, [detail, defaultConceptId]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]): void => {
    setForm((previous) => ({...previous, [key]: value}));
  };

  const optionLines = useMemo(() => splitLines(form.options), [form.options]);

  const save = (): void => {
    const formData = new FormData();
    if (form.id) formData.append('id', form.id);
    formData.append('conceptId', form.conceptId);
    formData.append('type', form.type);
    formData.append('body', form.body);
    formData.append('options', form.options);
    formData.append('distractors', form.distractors);
    formData.append('answerKey', form.answerKey);
    formData.append('acceptedAnswers', form.acceptedAnswers);
    formData.append('modelAnswer', form.modelAnswer);
    formData.append('markingPoints', form.markingPoints);
    formData.append('explanation', form.explanation);
    formData.append('difficulty', form.difficulty);
    formData.append('source', form.source);
    formData.append('pyqYear', form.pyqYear);
    formData.append('codeLanguage', form.codeLanguage);

    startTransition(async () => {
      const result = await saveQuestionAction(EMPTY, formData);
      setState(result);
      if (result.ok) {
        router.refresh();
        onClose();
      }
    });
  };

  const remove = (): void => {
    if (!form.id) return;
    const formData = new FormData();
    formData.append('id', form.id);

    startTransition(async () => {
      const result = await deleteQuestionAction(EMPTY, formData);
      setState(result);
      if (result.ok) {
        router.refresh();
        onClose();
      }
    });
  };

  const isMcq = form.type === 'MCQ1' || form.type === 'MCQ2' || form.type === 'MCQ3';
  const isManual = form.type === 'SHORT' || form.type === 'CODE';

  return (
    <Card padding={5}>
      <Stack gap={4}>
        <HStack justify="between" vAlign="center" gap={2}>
          <Heading level={3}>{form.id ? t('editTitle') : t('newTitle')}</Heading>
          <Button variant="ghost" size="sm" label={tCommon('close')} onClick={onClose} />
        </HStack>

        <QuestionPreview
          question={{
            type: form.type,
            body: form.body,
            options: optionLines,
            distractors: splitLines(form.distractors),
            answerKey: form.answerKey,
            modelAnswer: form.modelAnswer,
            marks: detail?.marks ?? null,
            codeLanguage: form.codeLanguage,
          }}
        />

        <Selector
          label={t('fieldType')}
          value={form.type}
          onChange={(value) => set('type', (value as QuestionTypeCode) ?? 'FIB')}
          isDisabled={Boolean(form.id)}
          labelTooltip={form.id ? t('typeLocked') : undefined}
          options={QUESTION_TYPES.map((type) => ({value: type, label: t(`type.${type}`)}))}
          width="100%"
        />

        <Selector
          label={t('fieldConcept')}
          value={form.conceptId}
          onChange={(value) => set('conceptId', value ?? '')}
          options={options.concepts.map((concept) => ({
            value: concept.id,
            label: `${concept.code} · ${concept.label}`,
          }))}
          width="100%"
        />
        {form.conceptId ? (
          <ConceptTools
            conceptId={form.conceptId}
            options={options}
            onMerged={(intoId) => set('conceptId', intoId)}
          />
        ) : null}

        <TextArea
          label={
            form.type === 'MATCH'
              ? t('fieldLeftItem')
              : form.type === 'CODE'
                ? t('fieldTask')
                : t('fieldBody')
          }
          description={form.type === 'FIB' ? t('fieldBodyBlankHint') : undefined}
          value={form.body}
          onChange={(value) => set('body', value)}
          rows={3}
          width="100%"
        />

        {isMcq ? (
          <TextArea
            label={t('fieldOptions')}
            description={t('fieldOptionsHint', {
              least: form.type === 'MCQ1' ? 4 : form.type === 'MCQ2' ? 5 : 6,
            })}
            value={form.options}
            onChange={(value) => set('options', value)}
            rows={5}
            width="100%"
          />
        ) : null}

        <AnswerField form={form} optionLines={optionLines} set={set} />

        {form.type === 'FIB' ? (
          <TextArea
            label={t('fieldAcceptedAnswers')}
            description={t('fieldAcceptedAnswersHint')}
            value={form.acceptedAnswers}
            onChange={(value) => set('acceptedAnswers', value)}
            rows={2}
            width="100%"
          />
        ) : null}

        {form.type === 'MATCH' ? (
          <TextArea
            label={t('fieldDistractors')}
            description={t('fieldDistractorsHint')}
            value={form.distractors}
            onChange={(value) => set('distractors', value)}
            rows={2}
            width="100%"
          />
        ) : null}

        {form.type === 'CODE' ? (
          <Selector
            label={t('fieldLanguage')}
            value={form.codeLanguage}
            onChange={(value) => set('codeLanguage', value ?? 'HTML')}
            options={[
              {value: 'HTML', label: t('languageHtml')},
              {value: 'JS', label: t('languageJs')},
            ]}
            width="100%"
          />
        ) : null}

        {isManual ? (
          <>
            <TextArea
              label={form.type === 'CODE' ? t('fieldModelSolution') : t('fieldModelAnswer')}
              value={form.modelAnswer}
              onChange={(value) => set('modelAnswer', value)}
              rows={4}
              hasSpellCheck={form.type !== 'CODE'}
              width="100%"
            />
            <TextArea
              label={t('fieldMarkingPoints')}
              description={t('fieldMarkingPointsHint')}
              value={form.markingPoints}
              onChange={(value) => set('markingPoints', value)}
              rows={3}
              width="100%"
            />
          </>
        ) : null}

        <HStack gap={2} wrap="wrap">
          <Selector
            label={t('fieldDifficulty')}
            value={form.difficulty}
            onChange={(value) => set('difficulty', (value as DifficultyCode) ?? 'MEDIUM')}
            options={(['EASY', 'MEDIUM', 'HARD'] as const).map((value) => ({
              value,
              label: t(`difficulty.${value}`),
            }))}
          />
          <Selector
            label={t('fieldSource')}
            value={form.source}
            onChange={(value) => set('source', (value as SourceCode) ?? 'FACULTY')}
            options={(['FACULTY', 'PYQ', 'MODEL_PAPER', 'TEXTBOOK'] as const).map((value) => ({
              value,
              label: t(`source.${value}`),
            }))}
          />
        </HStack>

        {form.source === 'PYQ' ? (
          <TextInput
            label={t('fieldPyqYear')}
            placeholder={t('fieldPyqYearHint')}
            value={form.pyqYear}
            onChange={(value) => set('pyqYear', value)}
            width="100%"
          />
        ) : null}

        <TextArea
          label={t('fieldExplanation')}
          description={t('fieldExplanationHint')}
          value={form.explanation}
          onChange={(value) => set('explanation', value)}
          rows={2}
          width="100%"
        />

        {state.ok === false && state.message ? (
          <Stack as="span" className={styles.errorText}>
            <Text color="inherit">{state.message}</Text>
          </Stack>
        ) : null}

        <HStack gap={2} justify="between" wrap="wrap">
          {form.id ? (
            <Button
              variant="ghost"
              label={t('deleteQuestion')}
              isDisabled={pending || detail?.status === 'PUBLISHED'}
              tooltip={detail?.status === 'PUBLISHED' ? t('deleteNeedsUnpublish') : undefined}
              onClick={remove}
            />
          ) : (
            <span />
          )}
          <HStack gap={2}>
            <Button variant="secondary" label={tCommon('cancel')} onClick={onClose} />
            <Button
              variant="primary"
              label={pending ? tCommon('submitting') : t('saveQuestion')}
              isDisabled={pending || form.conceptId === '' || form.body.trim() === ''}
              onClick={save}
            />
          </HStack>
        </HStack>

        {form.id && detail?.status === 'PUBLISHED' ? (
          <Text color="secondary" type="supporting">
            {t('editSendsBackForReview')}
          </Text>
        ) : null}
      </Stack>
    </Card>
  );
}

function AnswerField({
  form,
  optionLines,
  set,
}: {
  form: FormState;
  optionLines: string[];
  set: <K extends keyof FormState>(key: K, value: FormState[K]) => void;
}) {
  const t = useTranslations('questions');

  switch (form.type) {
    case 'TF':
      return (
        <Selector
          label={t('fieldAnswer')}
          value={form.answerKey === 'true' ? 'true' : 'false'}
          onChange={(value) => set('answerKey', value ?? 'false')}
          options={[
            {value: 'true', label: t('true')},
            {value: 'false', label: t('false')},
          ]}
          width="100%"
        />
      );

    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3': {
      const wanted = form.type === 'MCQ1' ? 1 : form.type === 'MCQ2' ? 2 : 3;
      return (
        <TextInput
          label={t('fieldCorrect')}
          description={t('fieldCorrectHint', {count: wanted})}
          value={form.answerKey}
          onChange={(value) => set('answerKey', value.toUpperCase())}
          status={
            optionLines.length > 0 && !lettersFit(form.answerKey, optionLines.length, wanted)
              ? {type: 'warning', message: t('fieldCorrectWarning', {count: wanted})}
              : undefined
          }
          width="100%"
        />
      );
    }

    case 'FIB':
    case 'MATCH':
      return (
        <TextInput
          label={form.type === 'MATCH' ? t('fieldRightItem') : t('fieldAnswer')}
          description={form.type === 'FIB' ? t('fieldAnswerHint') : undefined}
          value={form.answerKey}
          onChange={(value) => set('answerKey', value)}
          width="100%"
        />
      );

    default:
      return null;
  }
}

function lettersFit(answerKey: string, optionCount: number, wanted: number): boolean {
  const indexes = [
    ...new Set(
      answerKey
        .toUpperCase()
        .split(/[^A-Z]+/)
        .filter((letter) => letter !== '')
        .map((letter) => letter.charCodeAt(0) - 65),
    ),
  ];
  return indexes.length === wanted && indexes.every((index) => index >= 0 && index < optionCount);
}

function splitLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}
