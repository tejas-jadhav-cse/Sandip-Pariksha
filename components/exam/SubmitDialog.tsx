'use client';

import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import type {PaperTally} from './progress';

/**
 * The confirmation before a paper is handed in (spec §10.1).
 *
 * It shows the per-section counts because this is the last moment a student
 * can do anything about them, and a paper submitted with Q5 untouched because
 * they never opened that tab is a preventable mistake. The counts are against
 * what each section NEEDS: Q7's spare three and Q8's unused OR option are
 * optional, and saying "5 questions have no answer" about a complete paper
 * sent students back to answer questions that could not earn a mark.
 *
 * Worded as the board's client asks it — "Finish Exam Confirmation … Yes /
 * No" (owner, 20 Dec 2026) — with the counts under the question.
 */

export function SubmitDialog({
  tally,
  saving,
  submitState,
  onCancel,
  onConfirm,
}: {
  tally: PaperTally;
  /** An unsent answer is still in flight — say so rather than hiding it. */
  saving: boolean;
  submitState: 'idle' | 'submitting' | 'failed';
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations('exam');
  const tb = useTranslations('exam.board');
  const busy = submitState === 'submitting';

  return (
    <Dialog
      isOpen
      onOpenChange={(open: boolean) => {
        if (!open && !busy) onCancel();
      }}
      width={560}
      // "form": the backdrop stops dismissing the dialog once it has been
      // touched, so a stray click beside it cannot cancel a submit.
      purpose="form"
    >
      <DialogHeader title={tb('finishTitle')} onOpenChange={() => (busy ? undefined : onCancel())} />
      <Stack gap={4} padding={5}>
        <Text weight="semibold">{tb('finishQuestion')}</Text>

        <Table density="compact" dividers="rows">
          <TableHeader>
            <TableRow>
              <TableHeaderCell>{t('section')}</TableHeaderCell>
              <TableHeaderCell>
                <HStack hAlign="end">{t('answered')}</HStack>
              </TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            {tally.sections.map((row) => (
              <TableRow key={row.code}>
                <TableCell>
                  <Stack gap={0}>
                    <Text weight="semibold">{row.code}</Text>
                    <Text type="supporting" color="secondary">
                      {t(`sectionName.${row.code}`)}
                    </Text>
                  </Stack>
                </TableCell>
                <TableCell>
                  <Stack gap={0} hAlign="end">
                    <Text
                      weight="semibold"
                      color={row.missing > 0 ? 'primary' : 'secondary'}
                      hasTabularNumbers
                    >
                      {row.missing > 0
                        ? t('neededOf', {
                            answered: Math.min(row.answered, row.required),
                            required: row.required,
                          })
                        : t('neededDone', {required: row.required})}
                    </Text>
                    {row.optionalBlank > 0 && row.missing === 0 ? (
                      <Text type="supporting" color="secondary">
                        {t('optionalBlank', {count: row.optionalBlank})}
                      </Text>
                    ) : null}
                  </Stack>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        {tally.missing > 0 ? (
          <Text color="secondary">{t('submitUnanswered', {count: tally.missing})}</Text>
        ) : (
          <Text color="secondary">{t('submitAllNeeded')}</Text>
        )}
        {saving ? <Text color="secondary">{t('submitSaving')}</Text> : null}

        {submitState === 'failed' ? (
          <Banner status="error" collapsible={false} title={t('submitFailed')} />
        ) : null}

        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button
            variant="secondary"
            label={tb('no')}
            onClick={onCancel}
            isDisabled={busy}
          />
          <Button
            variant="primary"
            label={submitState === 'failed' ? t('submitRetryNow') : tb('yes')}
            onClick={onConfirm}
            isLoading={busy}
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}
