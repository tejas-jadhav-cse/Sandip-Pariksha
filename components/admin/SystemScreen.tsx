import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {List, ListItem} from '@astryxdesign/core/List';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {StatusDot} from '@astryxdesign/core/StatusDot';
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
 * System health (spec §12.4, Phase 2 §G4.3 and §G4.5).
 *
 * What is running, how full the server is, who is using it, and the last
 * thousand unhandled server errors. Rendered on the server from plain values;
 * nothing on it changes anything. On the Astryx scorecard template (D-137).
 */

export type Tone = 'success' | 'warning' | 'error' | 'neutral';

export interface SystemView {
  version: string;
  checkedAt: string;
  alerts: {key: string; title: string; body: string}[];
  tiles: {key: string; label: string; value: string; note: string; tone: Tone}[];
  services: {key: string; label: string; up: boolean; detail: string}[];
  resources: {key: string; label: string; value: string; note: string; tone: Tone; badge: string}[];
  resourcesNote: string;
  errors: {
    rows: {
      id: string;
      at: string;
      service: string;
      route: string;
      requestId: string;
      digest: string;
      message: string;
    }[];
    total: number;
    lastDay: number;
    page: number;
    pages: number;
  };
}

export async function SystemScreen({view}: {view: SystemView}) {
  const t = await getTranslations('system');

  return (
    <PageFrame
      width="wide"
      title={t('title')}
      subtitle={t('subtitle', {at: view.checkedAt})}
      meta={<Badge variant="neutral" label={t('version', {version: view.version})} />}
      actions={<Button href="/sa/system" variant="secondary" label={t('refresh')} />}
    >
      {view.alerts.map((alert) => (
        <Banner
          key={alert.key}
          status="error"
          collapsible={false}
          title={alert.title}
          description={alert.body}
        />
      ))}

      <Grid columns={{minWidth: 220, max: 4}} gap={4}>
        {view.tiles.map((tile) => (
          <StatTile
            key={tile.key}
            label={tile.label}
            value={tile.value}
            hint={tile.note}
            media={<StatusDot variant={tile.tone} label={tile.note || tile.label} />}
          />
        ))}
      </Grid>

      <Grid columns={{minWidth: 320, max: 2}} gap={6}>
        <PageSection title={t('services')}>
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

        <PageSection title={t('resources')} description={view.resourcesNote}>
          <Card padding={2}>
            <List hasDividers density="compact">
              {view.resources.map((resource) => (
                <ListItem
                  key={resource.key}
                  label={resource.label}
                  description={
                    <Text type="supporting" color="secondary">
                      {resource.note}
                    </Text>
                  }
                  endContent={
                    <HStack gap={2} vAlign="center">
                      <Text weight="semibold">{resource.value}</Text>
                      {resource.badge ? (
                        <Badge variant={resource.tone} label={resource.badge} />
                      ) : null}
                    </HStack>
                  }
                />
              ))}
            </List>
          </Card>
        </PageSection>
      </Grid>

      <PageSection
        title={t('errors.title')}
        description={t('errors.subtitle')}
        actions={
          <Badge
            variant={view.errors.lastDay > 0 ? 'warning' : 'neutral'}
            label={t('errors.lastDay', {count: view.errors.lastDay})}
          />
        }
      >
        <Card padding={view.errors.rows.length === 0 ? 5 : 2}>
          {view.errors.rows.length === 0 ? (
            <Text color="secondary">{t('errors.none')}</Text>
          ) : (
            <Table density="compact" dividers="rows" hasHover>
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>{t('errors.col.at')}</TableHeaderCell>
                  <TableHeaderCell>{t('errors.col.service')}</TableHeaderCell>
                  <TableHeaderCell>{t('errors.col.route')}</TableHeaderCell>
                  <TableHeaderCell>{t('errors.col.requestId')}</TableHeaderCell>
                  <TableHeaderCell>{t('errors.col.message')}</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.errors.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Text color="secondary">{row.at}</Text>
                    </TableCell>
                    <TableCell>{row.service}</TableCell>
                    <TableCell>
                      <Text type="code">{row.route}</Text>
                    </TableCell>
                    <TableCell>
                      <VStack gap={0}>
                        <Text type="code">{row.requestId}</Text>
                        {row.digest ? (
                          <Text type="supporting" color="secondary">
                            {t('errors.digest', {digest: row.digest})}
                          </Text>
                        ) : null}
                      </VStack>
                    </TableCell>
                    <TableCell>{row.message}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
        {view.errors.rows.length > 0 ? (
          <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
            <Text type="supporting" color="secondary">
              {t('errors.pageOf', {
                page: view.errors.page,
                pages: view.errors.pages,
                total: view.errors.total,
              })}
            </Text>
            <HStack gap={2}>
              <Button
                href={`/sa/system?page=${view.errors.page - 1}`}
                variant="secondary"
                size="sm"
                label={t('errors.newer')}
                isDisabled={view.errors.page <= 1}
              />
              <Button
                href={`/sa/system?page=${view.errors.page + 1}`}
                variant="secondary"
                size="sm"
                label={t('errors.older')}
                isDisabled={view.errors.page >= view.errors.pages}
              />
            </HStack>
          </HStack>
        ) : null}
        <Text type="supporting" color="secondary">
          {t('errors.howToRead')}
        </Text>
      </PageSection>
    </PageFrame>
  );
}
