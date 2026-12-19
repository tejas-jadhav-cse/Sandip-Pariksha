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
 * Marked-for-review is called out separately: the board's software evaluates
 * those answers, and students routinely believe it does not.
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
      <DialogHeader title={t('submitTitle')} onOpenChange={() => (busy ? undefined : onCancel())} />
      <Stack gap={4} padding={5}>
        <Text color="secondary">{t('submitBlurb')}</Text>

        <Table density="compact" dividers="rows">
          <TableHeader>
            <TableRow>
              <TableHeaderCell>{t('section')}</TableHeaderCell>
              <TableHeaderCell>
                <HStack hAlign="end">{t('answered')}</HStack>
              </TableHeaderCell>
              <TableHeaderCell>
                <HStack hAlign="end">{t('markedShort')}</HStack>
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
                <TableCell>
                  <HStack hAlign="end">
                    <Text color="secondary" hasTabularNumbers>
                      {row.marked}
                    </Text>
                  </HStack>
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
        {tally.marked > 0 ? (
          <Text color="secondary">{t('submitMarked', {count: tally.marked})}</Text>
        ) : null}
        {saving ? <Text color="secondary">{t('submitSaving')}</Text> : null}

        {submitState === 'failed' ? (
          <Banner status="error" collapsible={false} title={t('submitFailed')} />
        ) : null}

        <HStack gap={2} hAlign="end" wrap="wrap">
          <Button
            variant="secondary"
            label={t('keepWriting')}
            onClick={onCancel}
            isDisabled={busy}
          />
          <Button
            variant="primary"
            label={submitState === 'failed' ? t('submitRetryNow') : t('submitConfirm')}
            onClick={onConfirm}
            isLoading={busy}
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}
