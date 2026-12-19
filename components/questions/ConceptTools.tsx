'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {
  type QuestionActionState,
  mergeConceptAction,
  renameConceptAction,
} from '@/app/f/questions/actions';
import type {FilterOptions} from './types';
import {useQuestionError} from './useQuestionError';

/**
 * Rename or merge the concept a question is tagged to (D-123).
 *
 * Concepts come from each chapter's roadmap and there is no syllabus screen,
 * so this sits under the tag picker: the one place a teacher meets a concept
 * list and notices that two entries are one, or that a name is wrong.
 */
export function ConceptTools({
  conceptId,
  options,
  onMerged,
}: {
  conceptId: string;
  options: FilterOptions;
  /** The concept it was merged into, so the editor can re-tag the question. */
  onMerged: (intoId: string) => void;
}) {
  const t = useTranslations('questions');
  const router = useRouter();
  const showToast = useToast();
  const errorText = useQuestionError();
  const [open, setOpen] = useState<'rename' | 'merge' | null>(null);
  const [name, setName] = useState('');
  const [into, setInto] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const concept = options.concepts.find((entry) => entry.id === conceptId);
  if (!concept) return null;
  const siblings = options.concepts.filter(
    (entry) => entry.chapterId === concept.chapterId && entry.id !== concept.id,
  );

  const close = () => {
    setOpen(null);
    setProblem(null);
  };

  const rename = () =>
    startTransition(async () => {
      const result = await renameConceptAction(concept.id, name).catch((): QuestionActionState => ({
        ok: false,
        error: 'failed',
      }));
      if (!result.ok) return setProblem(errorText(result));
      showToast({body: t('toast.conceptRenamed', {name: name.trim()})});
      close();
      router.refresh();
    });

  const merge = () =>
    startTransition(async () => {
      if (!into) return;
      const result = await mergeConceptAction(concept.id, into).catch((): QuestionActionState => ({
        ok: false,
        error: 'failed',
      }));
      if (!result.ok) return setProblem(errorText(result));
      showToast({body: t('toast.conceptMerged', {count: result.count ?? 0})});
      onMerged(into);
      close();
      router.refresh();
    });

  return (
    <>
      <HStack gap={1} wrap="wrap">
        <Button
          variant="ghost"
          size="sm"
          label={t('conceptRename')}
          onClick={() => {
            setName(concept.label.replace(/^\S+\s/, ''));
            setOpen('rename');
          }}
        />
        <Button
          variant="ghost"
          size="sm"
          label={t('conceptMerge')}
          isDisabled={siblings.length === 0}
          onClick={() => {
            setInto(null);
            setOpen('merge');
          }}
        />
      </HStack>

      <Dialog
        isOpen={open !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) close();
        }}
        purpose="form"
        width={480}
      >
        <Stack gap={4}>
          <Heading level={3}>
            {open === 'merge'
              ? t('conceptMergeTitle', {code: concept.code})
              : t('conceptRenameTitle', {code: concept.code})}
          </Heading>

          {open === 'rename' ? (
            <TextInput label={t('conceptName')} value={name} onChange={setName} width="100%" />
          ) : (
            <Stack gap={2}>
              <Selector
                label={t('conceptMergeInto')}
                value={into ?? ''}
                onChange={(value: string) => setInto(value || null)}
                options={siblings.map((entry) => ({
                  value: entry.id,
                  label: `${entry.code} · ${entry.label}`,
                }))}
                width="100%"
              />
              <Text color="secondary" type="supporting">
                {t('conceptMergeHint', {code: concept.code})}
              </Text>
            </Stack>
          )}

          {problem ? (
            <Card padding={3} variant="red">
              <Text>{problem}</Text>
            </Card>
          ) : null}

          <HStack gap={2} hAlign="end">
            <Button variant="secondary" label={t('cancel')} onClick={close} />
            {open === 'rename' ? (
              <Button
                variant="primary"
                label={t('conceptRenameConfirm')}
                isLoading={pending}
                isDisabled={name.trim().length < 2}
                onClick={rename}
              />
            ) : (
              <Button
                variant="primary"
                label={t('conceptMergeConfirm')}
                isLoading={pending}
                isDisabled={!into}
                onClick={merge}
              />
            )}
          </HStack>
        </Stack>
      </Dialog>
    </>
  );
}
