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
 * Backups and export (spec §12.4, Phase 2 §G3).
 *
 * What the backup container did, read from the database: the last good
 * backup and its age, the last run (with its off-site copy), the last
 * restore check, and the snapshots kept. "Back up now" asks the container
 * for one; it does not run anything in the web process.
 *
 * It does not offer to restore. A restore replaces every answer every student
 * ever gave; it is a command on the server with the app stopped and a typed
 * confirmation (scripts/restore.sh), not a button.
 */

export interface BackupsView {
  state: 'ok' | 'stale' | 'failed' | 'never';
  ageHours: number | null;
  lastSuccessAt: string | null;
  requested: boolean;
  storageMb: string;
  lastRun: {
    at: string;
    ok: boolean;
    tag: string;
    snapshot: string;
    durationS: number;
    databaseMb: string;
    addedMb: string;
    offsite: 'ok' | 'skipped' | 'failed';
    error: string;
  } | null;
  verify: {
    at: string;
    ok: boolean;
    snapshot: string;
    durationS: number;
    checks: {name: string; ok: boolean; detail: string}[];
  } | null;
  snapshots: {id: string; at: string; tag: string; size: string}[];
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

  const offsiteLabel =
    view.lastRun?.offsite === 'ok'
      ? t('offsiteOk')
      : view.lastRun?.offsite === 'failed'
        ? t('offsiteFailed')
        : t('offsiteOff');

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
            label={view.requested ? t('requested') : t('runNow')}
            isDisabled={pending || view.requested}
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

      {view.state !== 'ok' ? (
        <Banner
          status="error"
          collapsible={false}
          title={t(`state.${view.state}.title`)}
          description={
            view.state === 'failed' && view.lastRun?.error
              ? `${t('state.failed.body')} ${view.lastRun.error}`
              : t(`state.${view.state}.body`)
          }
        />
      ) : null}

      <div className={styles.grid3}>
        <Card padding={4}>
          <Stack gap={1}>
            <span className={styles.kpiLabel}>{t('lastBackup')}</span>
            <span className={styles.kpiValueSm}>{view.lastSuccessAt ?? t('never')}</span>
            <Text type="supporting" color="secondary">
              {view.ageHours === null ? t('neverNote') : t('ageNote', {hours: view.ageHours})}
            </Text>
          </Stack>
        </Card>
        <Card padding={4}>
          <Stack gap={1}>
            <span className={styles.kpiLabel}>{t('offsite')}</span>
            <span className={styles.kpiValueSm}>{offsiteLabel}</span>
            <Text type="supporting" color="secondary">
              {t('retentionNote')}
            </Text>
          </Stack>
        </Card>
        <Card padding={4}>
          <Stack gap={1}>
            <span className={styles.kpiLabel}>{t('verify')}</span>
            <span className={styles.kpiValueSm}>
              {view.verify ? (view.verify.ok ? t('verifyOk') : t('verifyFailed')) : t('verifyNever')}
            </span>
            <Text type="supporting" color="secondary">
              {view.verify ? view.verify.at : t('verifyHow')}
            </Text>
          </Stack>
        </Card>
      </div>

      {view.lastRun ? (
        <Card padding={5}>
          <Stack gap={3}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Heading level={2}>{t('lastRun')}</Heading>
              <Badge
                variant={view.lastRun.ok ? 'success' : 'error'}
                label={view.lastRun.ok ? t('runOk') : t('runFailed')}
              />
            </HStack>
            <Text color="secondary">
              {t('runDetail', {
                at: view.lastRun.at,
                tag: view.lastRun.tag,
                seconds: view.lastRun.durationS,
                database: view.lastRun.databaseMb,
                added: view.lastRun.addedMb,
                uploads: view.storageMb,
              })}
            </Text>
          </Stack>
        </Card>
      ) : null}

      <Card padding={5}>
        <Stack gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Heading level={2}>{t('snapshots')}</Heading>
            {view.snapshots.length > 0 ? (
              <Badge variant="neutral" label={`${view.snapshots.length}`} />
            ) : null}
          </HStack>
          {view.snapshots.length === 0 ? (
            <Text color="secondary">{t('noSnapshots')}</Text>
          ) : (
            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{t('col.snapshot')}</th>
                    <th>{t('col.at')}</th>
                    <th>{t('col.kind')}</th>
                    <th>{t('col.size')}</th>
                  </tr>
                </thead>
                <tbody>
                  {view.snapshots.map((snapshot) => (
                    <tr key={snapshot.id}>
                      <td className={styles.mono}>{snapshot.id}</td>
                      <td className={styles.muted}>{snapshot.at}</td>
                      <td>{snapshot.tag}</td>
                      <td>{snapshot.size}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Stack>
      </Card>

      {view.verify ? (
        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={2}>{t('verifyTitle', {snapshot: view.verify.snapshot})}</Heading>
            <Stack gap={2}>
              {view.verify.checks.map((check) => (
                <HStack key={check.name} gap={2} vAlign="center" wrap="wrap">
                  <Badge
                    variant={check.ok ? 'success' : 'error'}
                    label={check.ok ? t('checkOk') : t('checkFailed')}
                  />
                  <Text weight="medium">{check.name}</Text>
                  <Text color="secondary">{check.detail}</Text>
                </HStack>
              ))}
            </Stack>
          </Stack>
        </Card>
      ) : null}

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
