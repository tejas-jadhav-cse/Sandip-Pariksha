'use client';

import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './StudentsScreen.module.css';
import type {SlipBrandingView, StudentView} from './types';

/**
 * Login slip preview — design/FacultyStudents.dc.html, aside.
 *
 * It shows what will come out of the printer, not a password: a password is
 * readable exactly once, in the PDF, right after it is issued (spec §13.6).
 * So the preview masks it until an issue or reset has actually happened, and
 * then offers the download for as long as the token lives.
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
    <Card padding={4}>
      <Stack gap={3}>
        <Heading level={2}>{t('slipPreviewTitle')}</Heading>

        <Stack gap={1.5} className={styles.slip}>
          <HStack justify="between" vAlign="center" gap={2}>
            <Text weight="bold" size="sm">
              {`${branding.collegeName} · ${branding.appName}`}
            </Text>
          </HStack>

          <Text weight="semibold" display="block">
            {sample ? `${sample.fullName} · ${sample.className}` : t('slipSampleName')}
          </Text>

          <Stack className={styles.slipRows}>
            <Text color="secondary" size="sm">
              {t('slipLoginId')}
            </Text>
            <Text type="code" size="sm" weight="semibold">
              {sample?.prn ?? '2026SUJC01234'}
            </Text>
            <Text color="secondary" size="sm">
              {t('slipPassword')}
            </Text>
            <Text type="code" size="sm" weight="semibold">
              {'•'.repeat(8)}
            </Text>
            <Text color="secondary" size="sm">
              {t('slipWebsite')}
            </Text>
            <Text size="sm">{branding.website}</Text>
          </Stack>

          <Text color="secondary" type="supporting" display="block">
            {t('slipNote')}
          </Text>
        </Stack>

        <Text color="secondary" type="supporting" display="block">
          {t('slipExplainer')}
        </Text>

        {slipToken ? (
          <Stack gap={2}>
            <Text>{t('slipsReady', {count: issuedCount ?? selected.length})}</Text>
            <Button
              variant="primary"
              size="lg"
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
          </Stack>
        ) : (
          <Button
            variant="primary"
            size="lg"
            width="100%"
            isDisabled={!mayIssuePasswords || selected.length === 0 || isPending}
            onClick={onPrint}
            label={t('printSlipsFor', {count: selected.length})}
          />
        )}
      </Stack>
    </Card>
  );
}
