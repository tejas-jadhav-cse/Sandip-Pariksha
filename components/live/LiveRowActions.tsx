'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Button} from '@astryxdesign/core/Button';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {HStack} from '@astryxdesign/core/Stack';
import {useToast} from '@astryxdesign/core/Toast';
import {deleteLiveExamAction} from '@/app/f/live/actions';

/**
 * One live exam's row actions (spec §12.3): the one thing a teacher most
 * likely wants from this row as a button, the rest in a menu.
 *
 * Edit and Delete appear only while the server would allow them (before the
 * start, or an empty lobby); Duplicate always — it changes nothing.
 */
export function LiveRowActions({
  id,
  title,
  primary,
  canChange,
  hasResults,
}: {
  id: string;
  title: string;
  primary: {label: string; href: string};
  /** Edit, reschedule and delete are still allowed. */
  canChange: boolean;
  /** Ended: the exports are worth offering. */
  hasResults: boolean;
}) {
  const t = useTranslations('live');
  const router = useRouter();
  const showToast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const remove = () => {
    startTransition(async () => {
      const outcome = await deleteLiveExamAction(id);
      setConfirming(false);
      if (!outcome.ok) {
        showToast({body: t(`createFailed.${outcome.reason}`), type: 'error'});
        return;
      }
      showToast({body: t('deleted', {title})});
      router.refresh();
    });
  };

  return (
    <HStack gap={1} vAlign="center" hAlign="end">
      <Button href={primary.href} variant="secondary" size="sm" label={primary.label} />
      <MoreMenu
        label={t('moreActions', {title})}
        size="sm"
        alignment="end"
        items={[
          {label: t('openControlRoom'), href: `/f/live/${id}`},
          ...(canChange ? [{label: t('editOrReschedule'), href: `/f/live/${id}/edit`}] : []),
          {label: t('duplicate'), href: `/f/live/new?from=${id}`},
          ...(hasResults
            ? [
                {type: 'divider' as const},
                {label: t('exportExcel'), href: `/api/live/${id}/export.xlsx`},
                {label: t('exportPdf'), href: `/api/live/${id}/export.pdf`},
              ]
            : []),
          ...(canChange
            ? [
                {type: 'divider' as const},
                {
                  label: t('delete'),
                  variant: 'destructive' as const,
                  onClick: () => setConfirming(true),
                },
              ]
            : []),
        ]}
      />
      <AlertDialog
        isOpen={confirming}
        onOpenChange={(open: boolean) => {
          if (!pending) setConfirming(open);
        }}
        title={t('deleteTitle', {title})}
        description={t('deleteBody')}
        actionLabel={t('deleteConfirm')}
        cancelLabel={t('cancel')}
        onAction={remove}
        isActionLoading={pending}
      />
    </HStack>
  );
}
