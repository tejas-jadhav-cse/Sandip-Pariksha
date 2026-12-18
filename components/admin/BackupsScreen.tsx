'use client';

import {useTransition, useState} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {List, ListItem} from '@astryxdesign/core/List';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';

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
    <PageFrame
      width="wide"
      title={t('title')}
      subtitle={t('subtitle')}
      actions={
        <>
          <Button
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
        </>
      }
    >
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

      <Grid columns={{minWidth: 240, max: 3}} gap={4}>
        <StatTile
          label={t('lastBackup')}
          value={view.lastSuccessAt ?? t('never')}
          hint={view.ageHours === null ? t('neverNote') : t('ageNote', {hours: view.ageHours})}
        />
        <StatTile label={t('offsite')} value={offsiteLabel} hint={t('retentionNote')} />
        <StatTile
          label={t('verify')}
          value={
            view.verify ? (view.verify.ok ? t('verifyOk') : t('verifyFailed')) : t('verifyNever')
          }
          hint={view.verify ? view.verify.at : t('verifyHow')}
        />
      </Grid>

      {view.lastRun ? (
        <PageSection
          title={t('lastRun')}
          actions={
            <Badge
              variant={view.lastRun.ok ? 'success' : 'error'}
              label={view.lastRun.ok ? t('runOk') : t('runFailed')}
            />
          }
        >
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
        </PageSection>
      ) : null}

      <PageSection
        title={t('snapshots')}
        actions={
          view.snapshots.length > 0 ? (
            <Badge variant="neutral" label={`${view.snapshots.length}`} />
          ) : null
        }
      >
        <Card padding={view.snapshots.length === 0 ? 5 : 2}>
          {view.snapshots.length === 0 ? (
            <Text color="secondary">{t('noSnapshots')}</Text>
          ) : (
            <Table density="compact" dividers="rows" hasHover>
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>{t('col.snapshot')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.at')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.kind')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.size')}</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.snapshots.map((snapshot) => (
                  <TableRow key={snapshot.id}>
                    <TableCell>
                      <Text type="code">{snapshot.id}</Text>
                    </TableCell>
                    <TableCell>
                      <Text color="secondary">{snapshot.at}</Text>
                    </TableCell>
                    <TableCell>{snapshot.tag}</TableCell>
                    <TableCell>{snapshot.size}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      </PageSection>

      {view.verify ? (
        <PageSection title={t('verifyTitle', {snapshot: view.verify.snapshot})}>
          <Card padding={2}>
            <List hasDividers density="compact">
              {view.verify.checks.map((check) => (
                <ListItem
                  key={check.name}
                  label={check.name}
                  description={check.detail}
                  endContent={
                    <Badge
                      variant={check.ok ? 'success' : 'error'}
                      label={check.ok ? t('checkOk') : t('checkFailed')}
                    />
                  }
                />
              ))}
            </List>
          </Card>
        </PageSection>
      ) : null}

      <PageSection title={t('restoreTitle')} description={t('restoreWhere')}>
        <Text color="secondary">{t('restoreBody')}</Text>
      </PageSection>
    </PageFrame>
  );
}
