'use client';

import Link from 'next/link';
import {useTransition, useState} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from '@/components/analytics/Analytics.module.css';

/**
 * Backups and export (spec §12.4, §19).
 *
 * The nightly backup is a cron container's job (docker/backup.sh); this page
 * says when it last ran and lets a super admin take one now — before a
 * migration, say, or before a live exam.
 *
 * It does not offer to restore. A restore is a command run on the server with
 * the services stopped, and a button that claims to do it from a browser
 * would be a lie about the hardest thing in the system. The README has the
 * procedure.
 */

export interface BackupsView {
  lastBackupAt: string | null;
  backupAgeHours: number | null;
  files: {name: string; sizeMb: string; at: string}[];
  storageMb: string;
  canRunNow: boolean;
}

export function BackupsScreen({
  view,
  runNow,
}: {
  view: BackupsView;
  runNow: () => Promise<{ok: boolean; message?: string}>;
}) {
  const t = useTranslations('backups');
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const stale = view.backupAgeHours === null || view.backupAgeHours > 36;

  return (
    <Stack gap={5} className={styles.page}>
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        <Stack gap={1}>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('subtitle')}</Text>
        </Stack>
        <HStack gap={2} wrap="wrap">
          <Button
            as={Link}
            href="/api/backups/manifest.json"
            variant="secondary"
            label={t('downloadManifest')}
          />
          <Button
            variant="primary"
            label={t('runNow')}
            isDisabled={pending || !view.canRunNow}
            onClick={() =>
              startTransition(async () => {
                const result = await runNow();
                setMessage(result.ok ? t('ran') : (result.message ?? t('failed')));
                router.refresh();
              })
            }
          />
        </HStack>
      </HStack>

      {message ? <Banner status="info" collapsible={false} title={message} /> : null}

      {stale ? (
        <Banner
          status="error"
          collapsible={false}
          title={t('staleTitle')}
          description={t('staleBody')}
        />
      ) : null}

      <div className={styles.grid3}>
        <Card padding={4}>
          <Stack gap={1}>
            <span className={styles.kpiLabel}>{t('lastBackup')}</span>
            <span className={styles.kpiValueSm}>{view.lastBackupAt ?? t('never')}</span>
            <Text type="supporting" color="secondary">
              {view.backupAgeHours === null
                ? t('neverNote')
                : t('ageNote', {hours: view.backupAgeHours})}
            </Text>
          </Stack>
        </Card>
        <Card padding={4}>
          <Stack gap={1}>
            <span className={styles.kpiLabel}>{t('uploads')}</span>
            <span className={styles.kpiValueSm}>{view.storageMb}</span>
            <Text type="supporting" color="secondary">
              {t('uploadsNote')}
            </Text>
          </Stack>
        </Card>
        <Card padding={4}>
          <Stack gap={1}>
            <span className={styles.kpiLabel}>{t('retention')}</span>
            <span className={styles.kpiValueSm}>{t('retentionValue')}</span>
            <Text type="supporting" color="secondary">
              {t('retentionNote')}
            </Text>
          </Stack>
        </Card>
      </div>

      <Card padding={5}>
        <Stack gap={3}>
          <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
            <Heading level={2}>{t('files')}</Heading>
            {view.files.length > 0 ? (
              <Badge variant="neutral" label={`${view.files.length}`} />
            ) : null}
          </HStack>
          {view.files.length === 0 ? (
            <Text color="secondary">{t('noFiles')}</Text>
          ) : (
            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{t('col.file')}</th>
                    <th>{t('col.size')}</th>
                    <th>{t('col.at')}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.files.map((file) => (
                    <tr key={file.name}>
                      <td className={styles.mono}>{file.name}</td>
                      <td>{file.sizeMb}</td>
                      <td className={styles.muted}>{file.at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Stack>
      </Card>

      <Card padding={5}>
        <Stack gap={2}>
          <Heading level={2}>{t('restoreTitle')}</Heading>
          <Text color="secondary">{t('restoreBody')}</Text>
          <Text type="supporting" color="secondary">
            {t('restoreWhere')}
          </Text>
        </Stack>
      </Card>
    </Stack>
  );
}
