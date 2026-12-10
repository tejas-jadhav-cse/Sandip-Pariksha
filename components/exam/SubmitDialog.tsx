'use client';

import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './Exam.module.css';
import {type ExamAnswer, type ExamPaperView, isAnswered} from './types';

/**
 * The confirmation before a paper is handed in (spec §10.1).
 *
 * It shows the per-section counts because this is the last moment a student
 * can do anything about them, and a paper submitted with Q5 untouched because
 * they never opened that tab is a preventable mistake. Marked-for-review is
 * called out separately: the board's software evaluates those answers, and
 * students routinely believe it does not.
 */

export function SubmitDialog({
  paper,
  answers,
  marked,
  saving,
  onCancel,
  onConfirm,
}: {
  paper: ExamPaperView;
  answers: Record<string, ExamAnswer>;
  marked: Record<string, boolean>;
  /** An unsent answer is still in flight — say so rather than hiding it. */
  saving: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations('exam');

  const rows = paper.sections.map((section) => {
    const answered = section.questions.filter((question) =>
      isAnswered(answers[question.questionId] ?? {kind: 'none'}),
    ).length;
    return {
      code: section.code,
      answered,
      total: section.questions.length,
      marked: section.questions.filter((question) => marked[question.questionId]).length,
    };
  });

  const unanswered = rows.reduce((total, row) => total + (row.total - row.answered), 0);
  const markedTotal = rows.reduce((total, row) => total + row.marked, 0);

  return (
    <Dialog
      isOpen
      onOpenChange={(open: boolean) => {
        if (!open) onCancel();
      }}
      width={560}
      // "form": the backdrop stops dismissing the dialog once it has been
      // touched, so a stray click beside it cannot cancel a submit.
      purpose="form"
    >
      <DialogHeader title={t('submitTitle')} onOpenChange={() => onCancel()} />
      <Stack gap={4} padding={5}>
        <Text color="secondary">{t('submitBlurb')}</Text>

        <table className={styles.mixTable} style={{width: '100%', borderCollapse: 'collapse'}}>
          <thead>
            <tr>
              <th style={{textAlign: 'left', padding: '6px 0'}}>
                <Text type="supporting" color="secondary" weight="semibold">
                  {t('section')}
                </Text>
              </th>
              <th style={{textAlign: 'right', padding: '6px 0'}}>
                <Text type="supporting" color="secondary" weight="semibold">
                  {t('answered')}
                </Text>
              </th>
              <th style={{textAlign: 'right', padding: '6px 0'}}>
                <Text type="supporting" color="secondary" weight="semibold">
                  {t('markedShort')}
                </Text>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.code} style={{borderTop: '1px solid var(--color-border)'}}>
                <td style={{padding: '8px 0'}}>
                  <Text type="supporting">{row.code}</Text>
                </td>
                <td style={{padding: '8px 0', textAlign: 'right'}}>
                  <Text
                    type="supporting"
                    weight="semibold"
                    color={row.answered === 0 ? 'secondary' : 'primary'}
                  >
                    {row.answered} / {row.total}
                  </Text>
                </td>
                <td style={{padding: '8px 0', textAlign: 'right'}}>
                  <Text type="supporting" color="secondary">
                    {row.marked}
                  </Text>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {unanswered > 0 ? (
          <Text color="secondary">{t('submitUnanswered', {count: unanswered})}</Text>
        ) : null}
        {markedTotal > 0 ? (
          <Text color="secondary">{t('submitMarked', {count: markedTotal})}</Text>
        ) : null}
        {saving ? <Text color="secondary">{t('submitSaving')}</Text> : null}

        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button variant="secondary" label={t('keepWriting')} onClick={onCancel} />
          <Button variant="primary" label={t('submitConfirm')} onClick={onConfirm} />
        </HStack>
      </Stack>
    </Dialog>
  );
}
