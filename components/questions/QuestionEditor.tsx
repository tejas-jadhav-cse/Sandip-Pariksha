'use client';

import {useEffect, useMemo, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Button} from '@astryxdesign/core/Button';
import {Banner} from '@astryxdesign/core/Banner';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack, StackItem} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {
  type QuestionActionState,
  deleteQuestionAction,
  saveQuestionAction,
  setQuestionStatusAction,
} from '@/app/f/questions/actions';
import {OPTION_LETTERS, QUESTION_TYPES} from '@/lib/questions/definition';
import {ConceptTools} from './ConceptTools';
import {QuestionPreview} from './QuestionPreview';
import {useQuestionError} from './useQuestionError';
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
 *
 * Saving can keep the panel open for the next question ("Save and add
 * another", which keeps the concept, type, difficulty and source), or approve
 * in the same step for a teacher who may approve. Closing with unsaved
 * changes asks first (the screen owns that question: it reports `isDirty`),
 * and so does Delete.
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
  mayApprove,
  onDirtyChange,
  onClose,
  onSaved,
}: {
  /** The question being edited, or null for a new one. */
  detail: QuestionDetailView | null;
  options: FilterOptions;
  defaultConceptId: string;
  /** This teacher may approve, so "Save and approve" is offered. */
  mayApprove: boolean;
  /** Whether the fields differ from what was opened or last saved. */
  onDirtyChange: (isDirty: boolean) => void;
  /** Close, asking first if anything is unsaved (the screen decides). */
  onClose: () => void;
  /** Saved or deleted: the panel can go without asking. */
  onSaved: () => void;
}) {
  const t = useTranslations('questions');
  const tCommon = useTranslations('common');
  const router = useRouter();
  const showToast = useToast();
  const errorText = useQuestionError();

  const [form, setForm] = useState<FormState>(() =>
    detail ? fromDetail(detail) : blank(defaultConceptId),
  );
  // What the fields held when opened or last saved, to tell an edit from none.
  const [baseline, setBaseline] = useState<FormState>(form);
  const [state, setState] = useState<QuestionActionState>(EMPTY);
  const [isDeleting, setDeleting] = useState(false);
  const [pending, startTransition] = useTransition();

  // Reopening the panel on a different row has to reload the fields; the panel
  // itself stays mounted so the aside does not jump.
  useEffect(() => {
    const next = detail ? fromDetail(detail) : blank(defaultConceptId);
    setForm(next);
    setBaseline(next);
    setState(EMPTY);
  }, [detail, defaultConceptId]);

  const isDirty = JSON.stringify(form) !== JSON.stringify(baseline);
  useEffect(() => {
    onDirtyChange(isDirty);
  }, [isDirty, onDirtyChange]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]): void => {
    setForm((previous) => ({...previous, [key]: value}));
  };

  const optionLines = useMemo(() => splitLines(form.options), [form.options]);

  type Then = 'close' | 'another' | 'approve';

  const save = (then: Then): void => {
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
      let result: QuestionActionState;
      try {
        result = await saveQuestionAction(EMPTY, formData);
        // Approving is a second, separate permission check on the server.
        if (result.ok && then === 'approve' && result.questionId) {
          const approval = new FormData();
          approval.append('id', result.questionId);
          approval.append('status', 'PUBLISHED');
          const approved = await setQuestionStatusAction(EMPTY, approval);
          if (!approved.ok) result = approved;
        }
      } catch {
        result = {ok: false, error: 'failed'};
      }
      setState(result);
      if (!result.ok) return;

      router.refresh();
      showToast({
        body:
          then === 'approve'
            ? t('toast.savedApproved')
            : then === 'another'
              ? t('toast.savedNext')
              : t('toast.saved'),
      });

      if (then === 'another') {
        // The next question of the same kind: keep what a batch shares.
        const next = {
          ...blank(form.conceptId),
          type: form.type,
          difficulty: form.difficulty,
          source: form.source,
          pyqYear: form.pyqYear,
          codeLanguage: form.codeLanguage,
        };
        setForm(next);
        setBaseline(next);
        return;
      }
      onSaved();
    });
  };

  const remove = (): void => {
    if (!form.id) return;
    const formData = new FormData();
    formData.append('id', form.id);

    startTransition(async () => {
      let result: QuestionActionState;
      try {
        result = await deleteQuestionAction(EMPTY, formData);
      } catch {
        result = {ok: false, error: 'failed'};
      }
      setDeleting(false);
      setState(result);
      if (result.ok) {
        showToast({body: t('toast.deleted')});
        router.refresh();
        onSaved();
      }
    });
  };

  const canSave = !pending && form.conceptId !== '' && form.body.trim() !== '';
  const isMcq = form.type === 'MCQ1' || form.type === 'MCQ2' || form.type === 'MCQ3';
  const isManual = form.type === 'SHORT' || form.type === 'CODE';

  return (
    <Stack gap={4}>
      <HStack hAlign="between" vAlign="center" gap={2}>
        <Heading level={2}>{form.id ? t('editTitle') : t('newTitle')}</Heading>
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

      {state.ok === false ? (
        <Banner status="error" collapsible={false} title={errorText(state)} />
      ) : null}

      {/* Said before the button that does it, not after. */}
      {form.id && detail?.status === 'PUBLISHED' ? (
        <Text color="secondary" type="supporting">
          {t('editSendsBackForReview')}
        </Text>
      ) : null}

      <HStack gap={2} vAlign="center" wrap="wrap">
        {form.id ? (
          <Button
            variant="ghost"
            label={t('deleteQuestion')}
            isDisabled={pending || detail?.status === 'PUBLISHED'}
            tooltip={detail?.status === 'PUBLISHED' ? t('deleteNeedsUnpublish') : undefined}
            onClick={() => setDeleting(true)}
          />
        ) : null}
        <StackItem size="fill" />
        <HStack gap={2} wrap="wrap" hAlign="end">
          <Button variant="secondary" label={tCommon('cancel')} onClick={onClose} />
          {form.id ? null : (
            <Button
              variant="secondary"
              label={t('saveAndAnother')}
              isDisabled={!canSave}
              onClick={() => save('another')}
            />
          )}
          {mayApprove ? (
            <Button
              variant="secondary"
              label={t('saveAndApprove')}
              isDisabled={!canSave}
              onClick={() => save('approve')}
            />
          ) : null}
          <Button
            variant="primary"
            label={t('saveQuestion')}
            isLoading={pending}
            isDisabled={!canSave}
            onClick={() => save('close')}
          />
        </HStack>
      </HStack>

      <AlertDialog
        isOpen={isDeleting}
        onOpenChange={(next) => (next ? undefined : setDeleting(false))}
        title={t('deleteConfirmTitle')}
        description={t('deleteConfirmBody')}
        actionLabel={t('deleteQuestion')}
        cancelLabel={tCommon('cancel')}
        isActionLoading={pending}
        onAction={remove}
      />
    </Stack>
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
          // Raw: the hint quotes a tag (<form>), which the message formatter
          // would otherwise read as rich-text markup and fail on.
          description={form.type === 'FIB' ? (t.raw('fieldAnswerHint') as string) : undefined}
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
