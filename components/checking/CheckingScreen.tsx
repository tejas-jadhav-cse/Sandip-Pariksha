'use client';

import {useEffect, useState, useTransition} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {CircleCheck} from 'lucide-react';
import {recheckAction, saveMarkAction} from '@/app/f/checking/actions';
import {BackButton} from '@/components/shell/BackButton';
import styles from './Checking.module.css';
import type {CheckingScreenProps} from './types';

/**
 * Checking one question across a class (spec §12.3,
 * design/FacultyChecking.dc.html).
 *
 * Three columns, and the middle one holds exactly one answer. Marking the
 * same question twenty-four times in a row is the fast way to be consistent,
 * and showing one answer at a time is what keeps it that way — a teacher who
 * can see the next three starts comparing them instead of marking them.
 *
 * Names are hidden by default and the toggle is right there in the header,
 * because the point is not secrecy but that the same answer should get the
 * same mark whoever wrote it.
 *
 * The keyboard is the real interface: digits give marks, Enter saves and
 * moves on. A teacher with 300 answers should never need the mouse.
 */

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

  const {question, questions, answer} = view;
  const [hideNames, setHideNames] = useState(true);
  const [marks, setMarks] = useState<number | null>(answer?.marksAwarded ?? null);
  const [remark, setRemark] = useState(answer?.remark ?? '');
  const [problem, setProblem] = useState<string | null>(null);

  // A new answer arrives as a fresh render of this page, so the pending mark
  // has to come back to nothing with it.
  useEffect(() => {
    setMarks(answer?.marksAwarded ?? null);
    setRemark(answer?.remark ?? '');
    setProblem(null);
  }, [answer?.attemptId, answer?.marksAwarded, answer?.remark]);

  const options = markOptions(question.marks);

  // A mark that has already been given is changed, not re-saved: the student
  // has been told a total, so the change needs a reason on the record and a
  // word to them (spec §9.3).
  const isRecheck = view.reviewing && answer?.marksAwarded !== null;
  const [reason, setReason] = useState('');

  const save = () => {
    if (!answer || marks === null) return;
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
        setProblem(outcome.reason === 'locked' ? t('lockedNow') : t('saveFailed'));
        return;
      }
      // Ask the server for the next unchecked answer past this one. The base
      // path differs by view: a paper's question, or a bank question across
      // every paper it appears in (D-61).
      const base = view.basePath ?? `/f/checking/${view.paperId}/${question.questionId}`;
      router.replace(`${base}?after=${answer.attemptId}`);
      router.refresh();
    });
  };

  // Digits give marks, Enter saves (spec §12.3).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.tagName === 'TEXTAREA') return;

      if (event.key === 'Enter' && marks !== null) {
        event.preventDefault();
        save();
        return;
      }
      if (!/^[0-9]$/.test(event.key)) return;

      const value = Number(event.key);
      if (value > question.marks) return;
      event.preventDefault();
      setMarks(value);
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <Stack gap={4} className={styles.page}>
      <Stack gap={3} className={styles.header}>
        <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap">
          <HStack gap={3} vAlign="center" wrap="wrap">
            <BackButton href="/f/checking" label={back('allSubmissions')} />
            <Heading level={1}>
              {t('heading', {
                paper: view.paperTitle,
                label: question.label,
                marks: question.marks,
              })}
            </Heading>
          </HStack>

          <HStack gap={4} vAlign="center" wrap="wrap">
            <Stack gap={1}>
              <HStack gap={3} hAlign="between">
                <Text type="supporting" color="secondary">
                  {t('checkedLabel')}
                </Text>
                <Text type="supporting" weight="semibold">
                  {t('checkedOf', {checked: view.checked, total: view.total})}
                </Text>
              </HStack>
              <div className={styles.progressTrack}>
                <div
                  className={styles.progressFill}
                  style={{
                    width: `${view.total === 0 ? 0 : Math.round((view.checked / view.total) * 100)}%`,
                  }}
                />
              </div>
            </Stack>

            <CheckboxInput
              label={t('hideNames')}
              value={hideNames}
              onChange={(value: boolean) => setHideNames(value)}
            />
          </HStack>
        </HStack>
      </Stack>

      <div className={styles.columns}>
        <Card padding={2} className={styles.sidebar}>
          <Stack gap={1}>
            <Text
              type="supporting"
              color="secondary"
              weight="semibold"
              style={{padding: '6px var(--spacing-2)'}}
            >
              {t('questionsInPaper')}
            </Text>
            <nav className={styles.questionNav}>
              {questions.map((entry) => (
                <Link
                  key={entry.questionId}
                  href={entry.href ?? `/f/checking/${view.paperId}/${entry.questionId}`}
                  className={`${styles.navRow} ${
                    entry.questionId === question.questionId ? styles.navOn : ''
                  }`}
                >
                  <span>{entry.label}</span>
                  <Text type="supporting" color={entry.remaining === 0 ? 'secondary' : 'primary'}>
                    {/* "All checked" would be a lie for a question nobody
                        answered — and most of Q7 is exactly that. */}
                    {entry.total === 0
                      ? t('noAnswers')
                      : entry.remaining === 0
                        ? t('allChecked')
                        : t('leftCount', {count: entry.remaining})}
                  </Text>
                </Link>
              ))}
            </nav>
          </Stack>
        </Card>

        <Stack gap={4} className={styles.middle}>
          <Card padding={5}>
            <Stack gap={2}>
              <Text type="supporting" color="secondary" weight="semibold">
                {t('questionEyebrow', {chapter: question.chapterName})}
              </Text>
              <Text size="lg">{question.body}</Text>
            </Stack>
          </Card>

          {answer ? (
            <Card padding={5}>
              <Stack gap={3}>
                <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                  <Text type="supporting" color="secondary" weight="semibold">
                    {t('answerOf', {
                      index: answer.index,
                      count: answer.count,
                      who:
                        hideNames || !answer.studentName ? t('studentHidden') : answer.studentName,
                    })}
                  </Text>
                  <HStack gap={2} vAlign="center">
                    {answer.orOption !== null ? (
                      <Badge variant="neutral" label={t('orOption', {option: answer.orOption})} />
                    ) : null}
                    <Text type="supporting" color="secondary">
                      {t('typedIn', {
                        minutes: Math.floor(answer.timeSpentS / 60),
                        seconds: answer.timeSpentS % 60,
                      })}
                    </Text>
                  </HStack>
                </HStack>

                {answer.isCode ? (
                  <div className={styles.answerCode}>
                    <div aria-hidden="true" className={styles.lineNumbers}>
                      {answer.answer
                        .split('\n')
                        .map((_, index) => index + 1)
                        .join('\n')}
                    </div>
                    <div className={styles.codeText}>{answer.answer || t('leftBlank')}</div>
                  </div>
                ) : (
                  <div className={styles.answerBox}>{answer.answer || t('leftBlank')}</div>
                )}

                {answer.hints.length > 0 ? (
                  <HStack gap={2} wrap="wrap" vAlign="center">
                    {answer.hints.map((hint) => (
                      <Badge
                        key={hint.text}
                        variant={hint.found ? 'success' : 'neutral'}
                        label={hint.text}
                      />
                    ))}
                    <Text type="supporting" color="secondary">
                      {t('hintsOnly')}
                    </Text>
                  </HStack>
                ) : null}
              </Stack>
            </Card>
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
        </Stack>

        <Stack gap={4} className={styles.aside}>
          <Card padding={5}>
            <Stack gap={2}>
              <Heading level={2}>{t('modelTitle')}</Heading>
              {question.modelAnswer ? (
                <Text color="secondary">{question.modelAnswer}</Text>
              ) : (
                <Text color="secondary">{t('noModelAnswer')}</Text>
              )}
              {question.markingPoints.map((point) => (
                <div key={point} className={styles.markingPoint}>
                  <Text type="supporting">{point.replace(/\s*—\s*[\d.½]+\s*$/, '')}</Text>
                  <Text type="supporting" weight="semibold">
                    {point.match(/—\s*([\d.½]+)\s*$/)?.[1] ?? ''}
                  </Text>
                </div>
              ))}
            </Stack>
          </Card>

          <Card padding={5}>
            <Stack gap={3}>
              <Heading level={2}>{t('marksTitle')}</Heading>

              <div
                className={styles.markGrid}
                role="radiogroup"
                aria-label={t('marksOutOf', {marks: question.marks})}
              >
                {options.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={marks === option.value}
                    aria-label={t('giveMarks', {marks: option.label})}
                    disabled={!answer || pending}
                    onClick={() => setMarks(option.value)}
                    className={`${styles.markButton} ${marks === option.value ? styles.markOn : ''}`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <label>
                <Text type="supporting" weight="medium">
                  {t('remarkLabel')}
                </Text>
                <textarea
                  className={styles.remark}
                  rows={3}
                  style={{width: '100%', marginTop: 6}}
                  value={remark}
                  disabled={!answer || pending}
                  placeholder={t('remarkPlaceholder')}
                  onChange={(event) => setRemark(event.target.value)}
                />
              </label>

              {isRecheck ? (
                <label>
                  <Text type="supporting" weight="medium">
                    {t('reasonLabel')}
                  </Text>
                  <textarea
                    className={styles.remark}
                    rows={2}
                    style={{width: '100%', marginTop: 6}}
                    value={reason}
                    disabled={pending}
                    placeholder={t('reasonPlaceholder')}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
              ) : null}

              {problem ? <Text color="secondary">{problem}</Text> : null}

              <Button
                variant="primary"
                width="100%"
                isDisabled={!answer || marks === null || pending}
                label={t(isRecheck ? 'changeMark' : 'saveAndNext', {
                  marks: marks === null ? '—' : labelFor(marks),
                  total: question.marks,
                })}
                onClick={save}
              />

              <Text type="supporting" color="secondary">
                {t('keyboardHint')}
              </Text>
            </Stack>
          </Card>
        </Stack>
      </div>
    </Stack>
  );
}
