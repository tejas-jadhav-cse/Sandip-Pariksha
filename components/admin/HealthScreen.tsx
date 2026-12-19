import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {Text} from '@astryxdesign/core/Text';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';

/**
 * System health — design/AdminDashboard.dc.html's four tiles, as a page of
 * their own (spec §12.4), on the Astryx scorecard template (D-137).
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
    <PageFrame width="wide" title={t('title')} subtitle={t('subtitle')}>
      {view.backupAlert ? (
        <Banner
          status="error"
          collapsible={false}
          title={view.backupAlert.title}
          description={view.backupAlert.body}
          endContent={
            <Button href="/sa/backups" variant="secondary" size="sm" label={t('openBackups')} />
          }
        />
      ) : null}

      <Grid columns={{minWidth: 220, max: 4}} gap={4}>
        {view.tiles.map((tile) => (
          <StatTile
            key={tile.key}
            label={tile.label}
            value={tile.value}
            media={
              <StatusDot
                variant={tile.ok ? 'success' : 'error'}
                label={tile.ok ? t('up') : t('down')}
              />
            }
          />
        ))}
      </Grid>

      <Grid columns={{minWidth: 320, max: 2}} gap={6}>
        <PageSection title={t('services')} description={view.workerNote}>
          <Card padding={2}>
            <List hasDividers density="compact">
              {view.services.map((service) => (
                <ListItem
                  key={service.key}
                  label={service.label}
                  description={
                    service.detail ? (
                      <Text type="supporting" color="secondary">
                        {service.detail}
                      </Text>
                    ) : undefined
                  }
                  endContent={
                    <Badge
                      variant={service.up ? 'success' : 'error'}
                      label={service.up ? t('up') : t('down')}
                    />
                  }
                />
              ))}
            </List>
          </Card>
        </PageSection>

        <PageSection title={t('counts')}>
          <VStack gap={4}>
            <Card padding={2}>
              <List hasDividers density="compact">
                {view.counts.map((count) => (
                  <ListItem
                    key={count.key}
                    label={count.label}
                    endContent={<Text weight="semibold">{count.value}</Text>}
                  />
                ))}
              </List>
            </Card>
            <HStack gap={4} wrap="wrap">
              <AstryxLink href="/sa/system">{t('toSystem')}</AstryxLink>
              <AstryxLink href="/sa/audit">{t('toAudit')}</AstryxLink>
              {/* View as has no sidebar entry; this is its way in (spec §12.4). */}
              <AstryxLink href="/sa/view-as">{t('toViewAs')}</AstryxLink>
              <AstryxLink href="/sa/backups">{t('toBackups')}</AstryxLink>
              <AstryxLink href="/api/health">{t('toProbe')}</AstryxLink>
            </HStack>
          </VStack>
        </PageSection>
      </Grid>
    </PageFrame>
  );
}
