import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from '@/components/analytics/Analytics.module.css';

/**
 * System health — design/AdminDashboard.dc.html's four tiles, as a page of
 * their own (spec §12.4).
 *
 * Opened when something is wrong, so every number here renders even with
 * half the stack unreachable: a page that errors because Redis is down is
 * useless precisely when it is needed.
 */

export interface HealthView {
  tiles: {key: string; label: string; value: string; ok: boolean}[];
  services: {key: string; label: string; up: boolean; detail: string | null}[];
  counts: {key: string; label: string; value: number}[];
  workerNote: string;
  /** Red banner when the last backup failed or is stale (Phase 2 §G3.4). */
  backupAlert: {title: string; body: string} | null;
}

export async function HealthScreen({view}: {view: HealthView}) {
  const t = await getTranslations('health');

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <Heading level={1}>{t('title')}</Heading>
        <Text color="secondary">{t('subtitle')}</Text>
      </Stack>

      {view.backupAlert ? (
        <Banner
          status="error"
          collapsible={false}
          title={view.backupAlert.title}
          description={view.backupAlert.body}
          endContent={<Button href="/sa/backups" variant="secondary" size="sm" label={t('openBackups')} />}
        />
      ) : null}

      <div className={styles.grid4}>
        {view.tiles.map((tile) => (
          <Card key={tile.key} padding={4}>
            <HStack gap={3} vAlign="center">
              <span
                className={styles.alertDot}
                style={{
                  background: tile.ok ? 'var(--color-success)' : 'var(--color-error)',
                  marginTop: 0,
                }}
                aria-hidden="true"
              />
              <Stack gap={0}>
                <span className={styles.kpiLabel}>{tile.label}</span>
                <Text weight="semibold">{tile.value}</Text>
              </Stack>
            </HStack>
          </Card>
        ))}
      </div>

      <div className={styles.grid2}>
        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={2}>{t('services')}</Heading>
            {view.services.map((service) => (
              <div key={service.key} className={styles.listRow}>
                <Stack gap={0}>
                  <Text>{service.label}</Text>
                  {service.detail ? (
                    <Text type="supporting" color="secondary">
                      {service.detail}
                    </Text>
                  ) : null}
                </Stack>
                <Badge
                  variant={service.up ? 'success' : 'error'}
                  label={service.up ? t('up') : t('down')}
                />
              </div>
            ))}
            <Text type="supporting" color="secondary">
              {view.workerNote}
            </Text>
          </Stack>
        </Card>

        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={2}>{t('counts')}</Heading>
            {view.counts.map((count) => (
              <div key={count.key} className={styles.listRow}>
                <Text>{count.label}</Text>
                <span className={styles.strong}>{count.value}</span>
              </div>
            ))}
            <HStack gap={3} wrap="wrap">
              <AstryxLink href="/sa/system">{t('toSystem')}</AstryxLink>
              <AstryxLink href="/sa/audit">{t('toAudit')}</AstryxLink>
              <AstryxLink href="/sa/backups">{t('toBackups')}</AstryxLink>
              <AstryxLink href="/api/health">{t('toProbe')}</AstryxLink>
            </HStack>
          </Stack>
        </Card>
      </div>
    </Stack>
  );
}
