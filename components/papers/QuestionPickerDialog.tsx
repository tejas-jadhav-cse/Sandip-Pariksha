'use client';

import {useEffect, useMemo, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {List, ListItem} from '@astryxdesign/core/List';
import {Spinner} from '@astryxdesign/core/Spinner';
import {HStack, Stack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {type WorkPayload, candidatesAction} from '@/app/f/papers/build/actions';
import type {QuestionSummary} from '@/lib/papers/build';
import {OPTION_LETTERS} from '@/lib/questions/definition';
import styles from './Papers.module.css';

/**
 * Choosing a question for one slot of the paper builder: every question that
 * fits the slot's chapter and section and is not already in the paper, least
 * seen first, searchable, with the chosen one in full beside the list. The
 * server decides what fits (`slotCandidates`); the list is what it returned.
 */
export function QuestionPickerDialog({
  payload,
  cellKey,
  title,
  onPick,
  onClose,
}: {
  /** The paper as it stands on the screen, taken when the dialog opened. */
  payload: WorkPayload;
  cellKey: string;
  title: string;
  onPick: (question: QuestionSummary) => void;
  onClose: () => void;
}) {
  const t = useTranslations('paperBuilder');
  const p = useTranslations('papers');
  const [loaded, setLoaded] = useState<{
    candidates: QuestionSummary[];
    /** A refusal, as a `papers.error` key translated when drawn. */
    error: {code: string; values: Record<string, string | number>} | null;
  } | null>(null);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    candidatesAction({...payload, cell: cellKey})
      .then((result) => {
        if (!alive) return;
        if (result.ok) {
          setLoaded({candidates: result.candidates, error: null});
          setSelectedId(result.candidates[0]?.id ?? null);
        } else {
          setLoaded({candidates: [], error: {code: result.error, values: result.values ?? {}}});
        }
      })
      .catch(() => {
        if (alive) setLoaded({candidates: [], error: {code: 'failed', values: {}}});
      });
    return () => {
      alive = false;
    };
  }, [payload, cellKey]);

  const candidates = useMemo(() => loaded?.candidates ?? [], [loaded]);
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === '') return candidates;
    return candidates.filter(
      (question) =>
        question.body.toLowerCase().includes(needle) ||
        question.conceptCode.toLowerCase().includes(needle) ||
        question.answer.toLowerCase().includes(needle),
    );
  }, [candidates, query]);
  const selected = shown.find((question) => question.id === selectedId) ?? null;

  return (
    <Dialog
      isOpen
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      purpose="form"
      width={960}
      maxHeight="90dvh"
    >
      <VStack gap={4} data-testid="question-picker">
        <DialogHeader
          title={title}
          subtitle={loaded ? t('pickerSubtitle', {count: candidates.length}) : t('pickerLoading')}
          onOpenChange={(isOpen) => {
            if (!isOpen) onClose();
          }}
        />

        {!loaded ? (
          <HStack hAlign="center" padding={6}>
            <Spinner size="lg" aria-label={t('pickerLoading')} />
          </HStack>
        ) : loaded.error ? (
          <Banner
            status="error"
            collapsible={false}
            title={p(`error.${loaded.error.code}` as 'error.failed', loaded.error.values)}
          />
        ) : candidates.length === 0 ? (
          <EmptyState title={t('pickerNone')} description={t('pickerNoneBody')} isCompact />
        ) : (
          <>
            <TextInput
              label={t('pickerSearch')}
              isLabelHidden
              placeholder={t('pickerSearch')}
              type="search"
              startIcon="search"
              value={query}
              onChange={setQuery}
              width="100%"
            />
            <Stack className={styles.pickerColumns}>
              <Stack className={styles.pickerList}>
                {shown.length === 0 ? (
                  <EmptyState title={t('pickerNoMatch')} isCompact />
                ) : (
                  <List hasDividers density="compact" header={t('pickerList')}>
                    {shown.map((question) => (
                      <ListItem
                        key={question.id}
                        itemKey={question.id}
                        isSelected={question.id === selectedId}
                        onClick={() => setSelectedId(question.id)}
                        label={
                          <Text maxLines={2} hasTruncateTooltip={false}>
                            {questionLine(question)}
                          </Text>
                        }
                        description={
                          <Text type="supporting" color="secondary">
                            {question.conceptCode} · {t('seen', {count: question.seen})}
                          </Text>
                        }
                      />
                    ))}
                  </List>
                )}
              </Stack>
              <Card padding={4}>
                {selected ? (
                  <QuestionPreview question={selected} />
                ) : (
                  <Text color="secondary">{t('pickerChoose')}</Text>
                )}
              </Card>
            </Stack>
          </>
        )}

        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button variant="secondary" label={p('cancel')} onClick={onClose} />
          <Button
            variant="primary"
            label={t('pickerUse')}
            isDisabled={!selected}
            onClick={() => {
              if (selected) onPick(selected);
            }}
          />
        </HStack>
      </VStack>
    </Dialog>
  );
}

/** A question in one line: a match pair as "left → right". */
export function questionLine(question: Pick<QuestionSummary, 'type' | 'body' | 'answer'>): string {
  return question.type === 'MATCH' ? `${question.body} → ${question.answer}` : question.body;
}

/** One question in full, with its answer — the picker's right-hand side. */
function QuestionPreview({question}: {question: QuestionSummary}) {
  const t = useTranslations('paperBuilder');
  const p = useTranslations('papers');
  return (
    <VStack gap={3}>
      <Text type="supporting" color="secondary">
        {t('pickerPreview')} ·{' '}
        {p('questionMeta', {marks: question.marks, concept: question.conceptCode})} ·{' '}
        {t('seen', {count: question.seen})}
      </Text>
      {question.type === 'CODE' ? (
        <CodeBlock
          code={question.body}
          hasLanguageLabel={false}
          hasCopyButton={false}
          isWrapped
          width="100%"
        />
      ) : (
        <Text>{question.body}</Text>
      )}
      {question.options.length > 0 ? (
        <List density="compact" edge="flush">
          {question.options.map((option, index) => (
            <ListItem
              key={`${index}-${option}`}
              label={`${OPTION_LETTERS[index] ?? index + 1}. ${option}`}
            />
          ))}
        </List>
      ) : null}
      <Card variant="green" padding={3}>
        <Text>{p('answer', {answer: question.answer})}</Text>
      </Card>
    </VStack>
  );
}
