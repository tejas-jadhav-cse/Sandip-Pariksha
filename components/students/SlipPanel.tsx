'use client';

import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import type {SlipBrandingView, StudentView} from './types';

/**
 * Login slip preview — design/FacultyStudents.dc.html, aside.
 *
 * It shows what will come out of the printer, not a password: a password is
 * readable exactly once, in the PDF, right after it is issued (spec §13.6).
 * So the preview masks it until an issue or reset has actually happened, and
 * then offers the download for as long as the token lives.
 *
 * It sits in the students page's end panel on a wide screen (D-137), so it
 * draws no card of its own; the slip inside is a card, as it will print.
 */
export function SlipPanel({
  selected,
  branding,
  slipToken,
  issuedCount,
  mayIssuePasswords,
  isPending,
  onPrint,
}: {
  selected: StudentView[];
  branding: SlipBrandingView;
  slipToken?: string;
  issuedCount?: number;
  mayIssuePasswords: boolean;
  isPending: boolean;
  onPrint: () => void;
}) {
  const t = useTranslations('students');
  const sample = selected[0];

  return (
    <VStack gap={4}>
      <Heading level={2}>{t('slipPreviewTitle')}</Heading>

      <Card padding={4}>
        <VStack gap={3}>
          <VStack gap={1}>
            <Text type="supporting" color="secondary">
              {`${branding.collegeName} · ${branding.appName}`}
            </Text>
            <Text weight="semibold" display="block">
              {sample ? `${sample.fullName} · ${sample.className}` : t('slipSampleName')}
            </Text>
          </VStack>

          <MetadataList>
            <MetadataListItem label={t('slipLoginId')}>
              <Text type="code">{sample?.prn ?? '2026SUJC01234'}</Text>
            </MetadataListItem>
            <MetadataListItem label={t('slipPassword')}>
              <Text type="code">{'•'.repeat(8)}</Text>
            </MetadataListItem>
            <MetadataListItem label={t('slipWebsite')}>
              <Text>{branding.website}</Text>
            </MetadataListItem>
          </MetadataList>

          <Text color="secondary" type="supporting" display="block">
            {t('slipNote')}
          </Text>
        </VStack>
      </Card>

      <Text color="secondary" type="supporting" display="block">
        {t('slipExplainer')}
      </Text>

      {slipToken ? (
        <VStack gap={2}>
          <Text>{t('slipsReady', {count: issuedCount ?? selected.length})}</Text>
          <Button
            variant="primary"
            width="100%"
            href={`/api/students/slips/${slipToken}`}
            label={t('printSlipsFor', {count: issuedCount ?? selected.length})}
          />
          <Button
            variant="secondary"
            width="100%"
            href={`/api/students/slips/${slipToken}?format=list`}
            label={t('downloadList')}
          />
        </VStack>
      ) : (
        <Button
          variant="primary"
          width="100%"
          isDisabled={!mayIssuePasswords || selected.length === 0 || isPending}
          onClick={onPrint}
          label={t('printSlipsFor', {count: selected.length})}
        />
      )}
    </VStack>
  );
}
