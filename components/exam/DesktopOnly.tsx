'use client';

import Link from 'next/link';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './Exam.module.css';

/**
 * "Open this exam on a desktop" (design/ExamDesktopOnly.dc.html, spec §12.2).
 *
 * The HSC IT theory paper is taken on a desktop in the board's own software
 * (spec §1), so practising it on a phone would be practising the wrong thing.
 * The page says that rather than just refusing, and gives the student
 * something to do instead — the learning pages are responsive on purpose.
 */

export function DesktopOnly({
  title,
  marks,
  minWidth,
  minHeight,
}: {
  title: string;
  marks: number;
  minWidth: number;
  minHeight: number;
}) {
  const t = useTranslations('exam');

  return (
    <div className={styles.page}>
      <Card padding={6} className={styles.guard}>
        <Stack gap={4} hAlign="center">
          <div className={styles.guardIcon} aria-hidden="true">
            <svg
              width="36"
              height="36"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <rect x="2" y="4" width="20" height="13" rx="2" />
              <path d="M8 21h8M12 17v4" />
            </svg>
          </div>

          <Heading level={1} justify="center">
            {t('desktopOnlyTitle')}
          </Heading>
          <Text color="secondary" justify="center">
            {t('desktopOnlyBody', {width: minWidth, height: minHeight})}
          </Text>

          <Stack gap={1} padding={3} className={styles.detail} width="100%">
            <Text type="supporting" color="secondary" weight="semibold">
              {t('yourExam')}
            </Text>
            <Text weight="semibold">{title}</Text>
            <Text type="supporting" color="secondary">
              {t('marksOnly', {marks})}
            </Text>
          </Stack>

          <Button as={Link} href="/s" variant="primary" label={t('keepRevising')} width="100%" />
        </Stack>
      </Card>
    </div>
  );
}
