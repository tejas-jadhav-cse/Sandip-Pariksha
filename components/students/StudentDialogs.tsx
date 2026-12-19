'use client';

import {useEffect, useState} from 'react';
import {useTranslations} from 'next-intl';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';

/**
 * The dialogs that change students — shared by the roll's selection toolbar
 * and one student's profile, so a class change asks the same question in
 * both places.
 *
 * Each one starts empty every time it opens (the last use's choice is not a
 * default for the next), and its confirm stays off until the choice can work.
 */

export function SetClassDialog({
  isOpen,
  count,
  streams,
  isPending,
  onClose,
  onConfirm,
}: {
  isOpen: boolean;
  count: number;
  streams: {code: string; name: string}[];
  isPending: boolean;
  onClose: () => void;
  onConfirm: (change: {streamCode: string; division: string}) => void;
}) {
  const t = useTranslations('students');
  const tCommon = useTranslations('common');
  const [streamCode, setStreamCode] = useState<string | null>(null);
  const [division, setDivision] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setStreamCode(null);
    setDivision('');
  }, [isOpen]);

  const isValid = Boolean(streamCode) || division.trim() !== '';

  return (
    <Dialog isOpen={isOpen} onOpenChange={(next) => (next ? undefined : onClose())} purpose="form">
      <Stack gap={4} padding={1}>
        <Heading level={3}>{t('setClassTitle')}</Heading>
        <Text color="secondary">{t('setClassBody', {count})}</Text>
        <Selector
          label={t('filterStream')}
          hasClear
          value={streamCode}
          onChange={setStreamCode}
          placeholder={t('unchanged')}
          options={streams.map((item) => ({value: item.code, label: item.name}))}
          width="100%"
        />
        <TextInput
          label={t('filterDivision')}
          value={division}
          onChange={setDivision}
          placeholder={t('unchanged')}
          width="100%"
        />
        {!isValid ? (
          <Text type="supporting" color="secondary">
            {t('setClassNeedsOne')}
          </Text>
        ) : null}
        <HStack gap={2} hAlign="end">
          <Button variant="secondary" label={tCommon('cancel')} onClick={onClose} />
          <Button
            variant="primary"
            label={t('setClass')}
            isLoading={isPending}
            isDisabled={!isValid || isPending}
            onClick={() => onConfirm({streamCode: streamCode ?? '', division: division.trim()})}
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}

export function MoveToBatchDialog({
  isOpen,
  count,
  batches,
  isPending,
  onClose,
  onConfirm,
}: {
  isOpen: boolean;
  count: number;
  batches: {id: string; name: string}[];
  isPending: boolean;
  onClose: () => void;
  onConfirm: (batchId: string) => void;
}) {
  const t = useTranslations('students');
  const tCommon = useTranslations('common');
  const [batchId, setBatchId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) setBatchId(null);
  }, [isOpen]);

  return (
    <Dialog isOpen={isOpen} onOpenChange={(next) => (next ? undefined : onClose())} purpose="form">
      <Stack gap={4} padding={1}>
        <Heading level={3}>{t('moveToBatchTitle')}</Heading>
        <Text color="secondary">{t('moveToBatchBody', {count})}</Text>
        <Selector
          label={t('moveToBatch')}
          hasClear
          value={batchId}
          onChange={setBatchId}
          placeholder={t('chooseBatch')}
          options={batches.map((batch) => ({value: batch.id, label: batch.name}))}
          width="100%"
        />
        <HStack gap={2} hAlign="end">
          <Button variant="secondary" label={tCommon('cancel')} onClick={onClose} />
          <Button
            variant="primary"
            label={t('moveToBatch')}
            isLoading={isPending}
            isDisabled={!batchId || isPending}
            onClick={() => batchId && onConfirm(batchId)}
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}

/** "Reset passwords and print slips": says plainly that the old ones stop working. */
export function ResetPasswordsDialog({
  isOpen,
  count,
  isPending,
  onClose,
  onConfirm,
}: {
  isOpen: boolean;
  count: number;
  isPending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations('students');
  const tCommon = useTranslations('common');
  return (
    <AlertDialog
      isOpen={isOpen}
      onOpenChange={(next) => (next ? undefined : onClose())}
      title={t('resetTitle')}
      description={t('resetBody', {count})}
      actionLabel={t('resetConfirm', {count})}
      actionVariant="primary"
      cancelLabel={tCommon('cancel')}
      isActionLoading={isPending}
      onAction={onConfirm}
    />
  );
}

export function BlockDialog({
  isOpen,
  count,
  isPending,
  onClose,
  onConfirm,
}: {
  isOpen: boolean;
  count: number;
  isPending: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations('students');
  const tCommon = useTranslations('common');
  return (
    <AlertDialog
      isOpen={isOpen}
      onOpenChange={(next) => (next ? undefined : onClose())}
      title={t('blockTitle')}
      description={t('blockBody', {count})}
      actionLabel={t('block')}
      cancelLabel={tCommon('cancel')}
      isActionLoading={isPending}
      onAction={onConfirm}
    />
  );
}
