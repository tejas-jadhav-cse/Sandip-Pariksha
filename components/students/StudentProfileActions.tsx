'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {
  type ActionState,
  moveToBatchAction,
  removeFromBatchAction,
  resetPasswordsAction,
  setBlockedAction,
  setClassAction,
  unlockAction,
} from '@/app/f/students/actions';
import {
  BlockDialog,
  MoveToBatchDialog,
  ResetPasswordsDialog,
  SetClassDialog,
} from './StudentDialogs';
import {useLeaveWarning, useStudentAction} from './useStudentAction';

/**
 * The actions on one student's profile (spec §14.2: Reset password, Change
 * class or stream, Export report) plus the ones the roll offers for a
 * selection — move to a batch, block or unblock, unlock.
 *
 * Every one goes through the same server action as the roll's toolbar, with
 * the same confirmation, so a change here is checked and audited exactly as
 * it is there. A reset ends in a dialog holding the student's one slip: the
 * new password exists nowhere else.
 */

type Open = 'none' | 'class' | 'batch' | 'reset' | 'block';

export function StudentProfileActions({
  userId,
  fullName,
  blocked,
  locked,
  batches,
  memberOf,
  streams,
  mayIssuePasswords,
  reportHref,
  viewAsHref,
}: {
  userId: string;
  fullName: string;
  blocked: boolean;
  locked: boolean;
  batches: {id: string; name: string}[];
  /** The batches this student is in, each of which can be left. */
  memberOf: {id: string; name: string}[];
  streams: {code: string; name: string}[];
  mayIssuePasswords: boolean;
  reportHref: string;
  /** Set only for the super admin (`user.impersonate`): start view-as here. */
  viewAsHref?: string;
}) {
  const router = useRouter();
  const t = useTranslations('students');
  const tProfile = useTranslations('profile');
  const tCommon = useTranslations('common');
  const [open, setOpen] = useState<Open>('none');
  const [slip, setSlip] = useState<{token: string; taken: boolean} | null>(null);
  const {run, isPending} = useStudentAction();

  useLeaveWarning(Boolean(slip && !slip.taken));

  const act = (
    action: Parameters<typeof run>[0],
    extra: Record<string, string>,
    success: (result: ActionState) => string,
  ) =>
    run(action, [userId], extra, success, (result) => {
      if (!result.ok) return;
      setOpen('none');
      if (result.slipToken) setSlip({token: result.slipToken, taken: false});
    });

  const notIn = batches.filter((batch) => !memberOf.some((member) => member.id === batch.id));

  return (
    <>
      <Button
        variant="secondary"
        label={tProfile('changeClass')}
        isDisabled={isPending}
        onClick={() => setOpen('class')}
      />
      {mayIssuePasswords ? (
        <Button
          variant="secondary"
          label={tProfile('resetPassword')}
          isDisabled={isPending}
          onClick={() => setOpen('reset')}
        />
      ) : null}
      <Button href={reportHref} variant="secondary" label={tProfile('exportReport')} />
      <MoreMenu
        label={tProfile('moreActions')}
        variant="secondary"
        isDisabled={isPending}
        alignment="end"
        items={[
          {
            label: t('moveToBatch'),
            isDisabled: notIn.length === 0,
            onClick: () => setOpen('batch'),
          },
          ...memberOf.map((batch) => ({
            label: tProfile('leaveBatch', {batch: batch.name}),
            onClick: () =>
              act(removeFromBatchAction, {batchId: batch.id}, (result) =>
                t('toast.removed', {count: result.count ?? 0, batch: batch.name}),
              ),
          })),
          ...(locked
            ? [
                {
                  label: t('unlock'),
                  onClick: () =>
                    act(unlockAction, {}, (result) =>
                      t('toast.unlocked', {count: result.count ?? 0}),
                    ),
                },
              ]
            : []),
          ...(viewAsHref
            ? [{label: tProfile('viewAs'), onClick: () => router.push(viewAsHref)}]
            : []),
          {type: 'divider' as const},
          blocked
            ? {
                label: t('unblock'),
                onClick: () =>
                  act(setBlockedAction, {blocked: 'false'}, (result) =>
                    t('toast.unblocked', {count: result.count ?? 0}),
                  ),
              }
            : {
                label: t('block'),
                variant: 'destructive' as const,
                onClick: () => setOpen('block'),
              },
        ]}
      />

      <SetClassDialog
        isOpen={open === 'class'}
        count={1}
        streams={streams}
        isPending={isPending}
        onClose={() => setOpen('none')}
        onConfirm={(change) =>
          act(setClassAction, change, (result) => t('toast.classSet', {count: result.count ?? 0}))
        }
      />
      <MoveToBatchDialog
        isOpen={open === 'batch'}
        count={1}
        batches={notIn}
        isPending={isPending}
        onClose={() => setOpen('none')}
        onConfirm={(batchId) =>
          act(moveToBatchAction, {batchId}, (result) =>
            t('toast.moved', {
              count: result.count ?? 0,
              batch: batches.find((batch) => batch.id === batchId)?.name ?? '',
            }),
          )
        }
      />
      <ResetPasswordsDialog
        isOpen={open === 'reset'}
        count={1}
        isPending={isPending}
        onClose={() => setOpen('none')}
        onConfirm={() =>
          act(resetPasswordsAction, {}, (result) => t('toast.reset', {count: result.count ?? 0}))
        }
      />
      <BlockDialog
        isOpen={open === 'block'}
        count={1}
        isPending={isPending}
        onClose={() => setOpen('none')}
        onConfirm={() =>
          act(setBlockedAction, {blocked: 'true'}, (result) =>
            t('toast.blocked', {count: result.count ?? 0}),
          )
        }
      />

      {/* The one slip, right after the reset: the only time it can be printed. */}
      <Dialog
        isOpen={slip !== null}
        onOpenChange={(next) => (next ? undefined : setSlip(null))}
        purpose="required"
      >
        <Stack gap={4} padding={1}>
          <Heading level={3}>{tProfile('slipTitle', {name: fullName})}</Heading>
          <Text color="secondary">{t('slipsOnce')}</Text>
          <HStack gap={2} hAlign="end" wrap="wrap">
            <Button variant="secondary" label={tCommon('close')} onClick={() => setSlip(null)} />
            <Button
              variant="primary"
              href={`/api/students/slips/${slip?.token ?? ''}`}
              label={t('printSlipsFor', {count: 1})}
              onClick={() => setSlip((current) => (current ? {...current, taken: true} : current))}
            />
          </HStack>
        </Stack>
      </Dialog>
    </>
  );
}
