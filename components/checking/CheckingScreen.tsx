'use client';

import {useEffect, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Divider} from '@astryxdesign/core/Divider';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {LayoutPanel} from '@astryxdesign/core/Layout';
import {List, ListItem} from '@astryxdesign/core/List';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {Kbd} from '@astryxdesign/core/Kbd';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {Token} from '@astryxdesign/core/Token';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {Check, CircleCheck} from 'lucide-react';
import {recheckAction, releaseAction, saveMarkAction} from '@/app/f/checking/actions';
import {enterSaves, isTypingTarget, markFromKey} from '@/lib/checking/keys';
import {BackLink} from '@/components/layout/BackLink';
import {PageFrame} from '@/components/layout/PageFrame';
import styles from './Checking.module.css';
import type {CheckingScreenProps} from './types';

/**
 * Checking one question across a class (spec §12.3,
 * design/FacultyChecking.dc.html), in the page frame (D-137).
 *
 * Three parts, and the middle one holds exactly one answer. Marking the same
 * question twenty-four times in a row is the fast way to be consistent, and
 * showing one answer at a time is what keeps it that way — a teacher who can
 * see the next three starts comparing them instead of marking them.
 *
 * On a desktop the model answer and the marks sit in the frame's end panel,
 * so they never scroll away from the answer; the question list sits beside
 * the answer when there is room and under it when there is not. On a tablet
 * or phone everything is one column.
 *
 * Names are hidden by default and the toggle is right there in the header,
 * because the point is not secrecy but that the same answer should get the
 * same mark whoever wrote it.
 *
 * The keyboard is the real interface: digits give marks, "." adds a half,
 * "-" and "=" step by a half, Enter saves and moves on. A teacher with 300
 * answers should never need the mouse.
 *
 * Previous goes back to the answer before this one (to correct a mark just
 * given); Skip moves on without saving, and the skipped answer comes back
 * once everything else has been offered. Both let go of this answer's lock.
 */

/** Which way the last move went, for the next answer's slide (D-158). */
let lastStep: 'forward' | 'back' = 'forward';

/** Half marks up to the question's own ceiling (spec §9.2). */
function markOptions(max: number): {value: number; label: string}[] {
  const out: {value: number; label: string}[] = [];
  for (let value = 0; value <= max; value += 0.5) {
    out.push({value, label: labelFor(value)});
  }
  return out;
}

function labelFor(value: number): string {
  const whole = Math.floor(value);
  const half = value - whole >= 0.5;
  if (!half) return String(whole);
  return whole === 0 ? '½' : `${whole}½`;
}

export function CheckingScreen({view}: CheckingScreenProps) {
  const t = useTranslations('checking');
  const back = useTranslations('back');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Desktop first: the server renders the panel layout, which is where this
  // screen is used; a tablet or phone folds it into one column on mount.
  const isNarrow = useMediaQuery('(max-width: 1023px)');

  const {question, questions, answer} = view;
  const [hideNames, setHideNames] = useState(true);
  const [marks, setMarks] = useState<number | null>(answer?.marksAwarded ?? null);
  const [remark, setRemark] = useState(answer?.remark ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  // A new answer arrives as a fresh render of this page, so the pending mark
  // has to come back to nothing with it.
  useEffect(() => {
    setMarks(answer?.marksAwarded ?? null);
    setRemark(answer?.remark ?? '');
    setReason('');
    setProblem(null);
  }, [answer?.attemptId, answer?.marksAwarded, answer?.remark]);

  const options = markOptions(question.marks);

  // A mark the student has already been told (their total is out) is
  // changed, not re-saved: the change needs a reason on the record and a word
  // to them (spec §9.3). Before that, going back to fix a mark is just
  // checking.
  const isRecheck = Boolean(answer && answer.marksAwarded !== null && answer.released);

  // Every step keeps the queue's filters (by-question view).
  const base = view.basePath ?? `/f/checking/${view.paperId}/${question.questionId}`;
  const go = (params: Record<string, string>) => {
    const query = new URLSearchParams({...(view.baseQuery ?? {}), ...params}).toString();
    router.replace(query ? `${base}?${query}` : base);
    router.refresh();
  };

  /** Previous and Skip: let go of this answer, then move. */
  const moveAway = (params: Record<string, string>) => {
    if (!answer) return;
    setProblem(null);
    startTransition(async () => {
      await releaseAction(answer.attemptId, answer.questionId);
      go(params);
    });
  };
  const stepClass = lastStep === 'back' ? 'motion-step-back' : 'motion-step-forward';
  const previous = () =>
    answer &&
    (lastStep = 'back') &&
    moveAway({before: answer.attemptId, ...(view.reviewing ? {review: '1'} : {})});
  const skip = () =>
    answer &&
    (lastStep = 'forward') &&
    moveAway({after: answer.attemptId, ...(view.reviewing ? {review: '1'} : {})});

  const save = () => {
    if (!answer || marks === null) return;
    lastStep = 'forward';
    if (isRecheck && reason.trim().length < 3) {
      setProblem(t('reasonRequired'));
      return;
    }
    setProblem(null);

    startTransition(async () => {
      const outcome = isRecheck
        ? await recheckAction({
            attemptId: answer.attemptId,
            questionId: answer.questionId,
            marks,
            reason: reason.trim(),
          })
        : await saveMarkAction({
            attemptId: answer.attemptId,
            questionId: answer.questionId,
            marks,
            remark: remark.trim() || undefined,
          });

      if (!outcome.ok) {
        setProblem(
          outcome.reason === 'locked'
            ? t('lockedNow')
            : outcome.reason === 'released'
              ? t('releasedNow')
              : t('saveFailed'),
        );
        return;
      }
      // Ask the server for the next unchecked answer past this one. The base
      // path differs by view: a paper's question, or a bank question across
      // every paper it appears in (D-61).
      go({after: answer.attemptId});
    });
  };

  // Digits give marks, "." a half, "-"/"=" step by a half, Enter saves
  // (spec §12.3) — but never while typing a remark, and Enter never on a
  // link or a button, where it already means "press this".
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target =
        event.target instanceof HTMLElement
          ? {
              tagName: event.target.tagName,
              type: event.target instanceof HTMLInputElement ? event.target.type : undefined,
              isContentEditable: event.target.isContentEditable,
            }
          : null;

      if (event.key === 'Enter') {
        if (marks === null || pending || !enterSaves(target)) return;
        event.preventDefault();
        save();
        return;
      }

      if (!answer || pending || isTypingTarget(target)) return;
      const next = markFromKey(event.key, marks, question.marks);
      if (next === undefined) return;
      event.preventDefault();
      setMarks(next);
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // --- The question list --------------------------------------------------
  const questionList = (
    <VStack as="nav" aria-label={t('questionsInPaper')} gap={2} className={styles.queueList}>
      <Text type="label" color="secondary">
        {t('questionsInPaper')}
      </Text>
      <Card padding={2}>
        <List density="compact">
          {questions.map((entry) => (
            <ListItem
              key={entry.questionId}
              href={entry.href ?? `/f/checking/${view.paperId}/${entry.questionId}`}
              isSelected={entry.questionId === question.questionId}
              label={entry.label}
              endContent={
                <Text type="supporting" color={entry.remaining === 0 ? 'secondary' : 'primary'}>
                  {/* "All checked" would be a lie for a question nobody
                      answered — and most of Q7 is exactly that. */}
                  {entry.total === 0
                    ? t('noAnswers')
                    : entry.remaining === 0
                      ? t('allChecked')
                      : t('leftCount', {count: entry.remaining})}
                </Text>
              }
            />
          ))}
        </List>
      </Card>
    </VStack>
  );

  // --- The model answer ---------------------------------------------------
  const model = (
    <VStack gap={3}>
      <Heading level={3} accessibilityLevel={2}>
        {t('modelTitle')}
      </Heading>
      {/* Primary, not secondary: it is the reference a teacher reads most. */}
      <VStack className={styles.preserveLines}>
        <Text color={question.modelAnswer ? 'primary' : 'secondary'}>
          {question.modelAnswer ?? t('noModelAnswer')}
        </Text>
      </VStack>
      {question.markingPoints.length > 0 ? (
        <List hasDividers density="compact">
          {question.markingPoints.map((point) => (
            <ListItem
              key={point}
              align="first-line"
              label={<Text type="supporting">{point.replace(/\s*—\s*[\d.½]+\s*$/, '')}</Text>}
              endContent={
                <Text type="supporting" weight="semibold">
                  {point.match(/—\s*([\d.½]+)\s*$/)?.[1] ?? ''}
                </Text>
              }
            />
          ))}
        </List>
      ) : null}
    </VStack>
  );

  // --- The marks ----------------------------------------------------------
  const marksForm = (
    <VStack gap={4}>
      <Heading level={3} accessibilityLevel={2}>
        {t('marksTitle')}
      </Heading>

      <RadioList
        label={t('marksOutOf', {marks: question.marks})}
        orientation="horizontal"
        value={marks === null ? '' : String(marks)}
        onChange={(value: string) => setMarks(Number(value))}
        isDisabled={!answer || pending}
        controlClassName={styles.markList}
      >
        {options.map((option) => (
          <RadioListItem
            key={option.value}
            value={String(option.value)}
            label={option.label}
            aria-label={t('giveMarks', {marks: option.label})}
          />
        ))}
      </RadioList>

      <TextArea
        label={t('remarkLabel')}
        value={remark}
        onChange={(value: string) => setRemark(value)}
        rows={3}
        isDisabled={!answer || pending}
        placeholder={t('remarkPlaceholder')}
        width="100%"
      />

      {isRecheck ? (
        <TextArea
          label={t('reasonLabel')}
          value={reason}
          onChange={(value: string) => setReason(value)}
          rows={2}
          isDisabled={pending}
          placeholder={t('reasonPlaceholder')}
          width="100%"
        />
      ) : null}

      {problem ? <Banner status="error" collapsible={false} title={problem} /> : null}

      <Button
        variant="primary"
        size="lg"
        width="100%"
        isDisabled={!answer || marks === null || pending}
        label={t(isRecheck ? 'changeMark' : 'saveAndNext', {
          marks: marks === null ? '—' : labelFor(marks),
          total: question.marks,
        })}
        onClick={save}
      />

      <HStack gap={2}>
        <Button
          variant="secondary"
          label={t('previous')}
          isDisabled={!answer || !view.hasPrevious || pending}
          onClick={previous}
        />
        <Button
          variant="secondary"
          label={t('skip')}
          isDisabled={!answer || pending}
          onClick={skip}
        />
      </HStack>

      <VStack gap={2}>
        <Text type="supporting" color="secondary" weight="semibold">
          {t('keysTitle')}
        </Text>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Kbd keys="0" />
          <Text type="supporting" color="secondary">
            –
          </Text>
          <Kbd keys={String(Math.min(9, Math.floor(question.marks)))} />
          <Text type="supporting" color="secondary">
            {t('keysWhole')}
          </Text>
        </HStack>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Kbd keys="." />
          <Text type="supporting" color="secondary">
            {t('keysHalf')}
          </Text>
        </HStack>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Kbd keys="-" />
          <Kbd keys="=" />
          <Text type="supporting" color="secondary">
            {t('keysStep')}
          </Text>
        </HStack>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Kbd keys="enter" />
          <Text type="supporting" color="secondary">
            {t('keysSave')}
          </Text>
        </HStack>
      </VStack>
    </VStack>
  );

  return (
    <PageFrame
      width="full"
      before={<BackLink href="/f/checking" label={back('allSubmissions')} />}
      title={t('heading', {
        paper: view.paperTitle,
        label: question.label,
        marks: question.marks,
      })}
      actions={
        <>
          <VStack width={220}>
            <ProgressBar
              label={t('checkedLabel')}
              value={view.checked}
              max={Math.max(1, view.total)}
              hasValueLabel
              formatValueLabel={() => t('checkedOf', {checked: view.checked, total: view.total})}
            />
          </VStack>
          <CheckboxInput
            label={t('hideNames')}
            value={hideNames}
            onChange={(value: boolean) => setHideNames(value)}
          />
        </>
      }
      end={
        isNarrow ? undefined : (
          <LayoutPanel
            width={340}
            padding={5}
            hasDivider
            role="complementary"
            label={t('marksTitle')}
          >
            <VStack gap={5}>
              {model}
              <Divider />
              {marksForm}
            </VStack>
          </LayoutPanel>
        )
      }
    >
      {/* The list beside the answer when the content is wide enough, under it
          when it is not (a container query: the end panel takes its share). */}
      <VStack className={styles.workbench}>
        <div className={styles.workbenchGrid}>
          {questionList}

          <VStack gap={4} className={styles.work}>
            <Card padding={5}>
              <VStack gap={2}>
                <Text type="supporting" color="secondary" weight="semibold">
                  {t('questionEyebrow', {chapter: question.chapterName})}
                </Text>
                <Text type="large">{question.body}</Text>
              </VStack>
            </Card>

            {answer ? (
              // Each answer steps in: Save and Skip from the right, Previous
              // from the left (D-158). Enter-only, so checking never waits.
              <div key={answer.attemptId} className={stepClass}>
                <Card padding={5}>
                  <VStack gap={3}>
                    <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                      <Text type="supporting" color="secondary" weight="semibold">
                        {t('answerOf', {
                          index: answer.index,
                          count: answer.count,
                          who:
                            hideNames || !answer.studentName
                              ? t('studentHidden')
                              : answer.studentName,
                        })}
                      </Text>
                      <HStack gap={2} vAlign="center">
                        {answer.orOption !== null ? (
                          <Badge
                            variant="neutral"
                            label={t('orOption', {option: answer.orOption})}
                          />
                        ) : null}
                        <Text type="supporting" color="secondary">
                          {t('typedIn', {
                            minutes: Math.floor(answer.timeSpentS / 60),
                            seconds: answer.timeSpentS % 60,
                          })}
                        </Text>
                      </HStack>
                    </HStack>

                    {!answer.counts ? (
                      <Banner
                        status="info"
                        collapsible={false}
                        title={t('notCountedTitle')}
                        description={
                          question.section === 'Q7' ? t('notCountedShort') : t('notCountedOr')
                        }
                      />
                    ) : null}

                    {answer.isCode && answer.answer ? (
                      <CodeBlock
                        code={answer.answer}
                        hasLineNumbers
                        hasLanguageLabel={false}
                        hasCopyButton={false}
                        isWrapped
                        width="100%"
                        size="sm"
                      />
                    ) : (
                      <Card variant="muted" padding={4}>
                        <VStack className={styles.preserveLines}>
                          <Text>{answer.answer || t('leftBlank')}</Text>
                        </VStack>
                      </Card>
                    )}

                    {answer.hints.length > 0 ? (
                      <HStack gap={2} wrap="wrap" vAlign="center">
                        {answer.hints.map((hint) => (
                          <Token
                            key={hint.text}
                            size="sm"
                            color={hint.found ? 'green' : 'default'}
                            icon={hint.found ? <Check size={14} aria-hidden="true" /> : undefined}
                            label={hint.text}
                          />
                        ))}
                        <Text type="supporting" color="secondary">
                          {t('hintsOnly')}
                        </Text>
                      </HStack>
                    ) : null}
                  </VStack>
                </Card>
              </div>
            ) : (
              <Card padding={6}>
                <EmptyState
                  icon={<CircleCheck size={32} aria-hidden="true" />}
                  title={view.lockedBy ? t('allLockedTitle') : t('doneTitle')}
                  description={
                    view.lockedBy
                      ? t('allLockedBody', {name: view.lockedBy.name})
                      : t('doneBody', {label: question.label})
                  }
                />
              </Card>
            )}

            {isNarrow ? (
              <>
                <Card padding={5}>{marksForm}</Card>
                <Card padding={5}>{model}</Card>
              </>
            ) : null}
          </VStack>
        </div>
      </VStack>
    </PageFrame>
  );
}
