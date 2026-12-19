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
 * Printing slips for students who already have passwords means giving them
 * new ones, so the button says so: "Reset passwords and print slips", with a
 * confirmation that the old passwords stop working.
 *
 * It appears only once there is something to print — students selected, or
 * passwords just issued — so the roll keeps the width the rest of the time
 * (D-137's end panel from 1180 px, under the table below that).
 */
export function SlipPanel({
  selected,
  branding,
  slipToken,
  issuedCount,
  mayIssuePasswords,
  isPending,
  onPrint,
  onDownloaded,
}: {
  selected: StudentView[];
  branding: SlipBrandingView;
  slipToken?: string;
  issuedCount?: number;
  mayIssuePasswords: boolean;
  isPending: boolean;
  onPrint: () => void;
  /** A download was started, so leaving the page no longer loses passwords. */
  onDownloaded: () => void;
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
            onClick={onDownloaded}
          />
          <Button
            variant="secondary"
            width="100%"
            href={`/api/students/slips/${slipToken}?format=list`}
            label={t('downloadList')}
            onClick={onDownloaded}
          />
          <Text color="secondary" type="supporting" display="block">
            {t('slipsOnce')}
          </Text>
        </VStack>
      ) : mayIssuePasswords && selected.length > 0 ? (
        <Button
          variant="primary"
          width="100%"
          isDisabled={isPending}
          onClick={onPrint}
          label={t('resetAndPrintFor', {count: selected.length})}
        />
      ) : null}
    </VStack>
  );
}
