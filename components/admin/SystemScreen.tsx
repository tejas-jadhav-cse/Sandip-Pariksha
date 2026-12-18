import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from '@/components/analytics/Analytics.module.css';

/**
 * System health (spec §12.4, Phase 2 §G4.3 and §G4.5).
 *
 * What is running, how full the server is, who is using it, and the last
 * thousand unhandled server errors. Rendered on the server from plain values;
 * nothing on it changes anything.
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

const DOT: Record<Tone, string> = {
  success: 'var(--color-success)',
  warning: 'var(--color-warning)',
  error: 'var(--color-error)',
  neutral: 'var(--color-text-disabled)',
};

export async function SystemScreen({view}: {view: SystemView}) {
  const t = await getTranslations('system');

  return (
    <Stack gap={5} className={styles.page}>
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        <Stack gap={1}>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('subtitle', {at: view.checkedAt})}</Text>
        </Stack>
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Badge variant="neutral" label={t('version', {version: view.version})} />
          <Button href="/sa/system" variant="secondary" size="sm" label={t('refresh')} />
        </HStack>
      </HStack>

      {view.alerts.map((alert) => (
        <Banner
          key={alert.key}
          status="error"
          collapsible={false}
          title={alert.title}
          description={alert.body}
        />
      ))}

      <div className={styles.grid4}>
        {view.tiles.map((tile) => (
          <Card key={tile.key} padding={4}>
            <HStack gap={3} vAlign="start">
              <span
                className={styles.alertDot}
                style={{background: DOT[tile.tone]}}
                aria-hidden="true"
              />
              <Stack gap={0}>
                <span className={styles.kpiLabel}>{tile.label}</span>
                <span className={styles.kpiValueSm}>{tile.value}</span>
                <Text type="supporting" color="secondary">
                  {tile.note}
                </Text>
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
          </Stack>
        </Card>

        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={2}>{t('resources')}</Heading>
            {view.resources.map((resource) => (
              <div key={resource.key} className={styles.listRow}>
                <Stack gap={0}>
                  <Text>{resource.label}</Text>
                  <Text type="supporting" color="secondary">
                    {resource.note}
                  </Text>
                </Stack>
                <HStack gap={2} vAlign="center">
                  <span className={styles.strong}>{resource.value}</span>
                  {resource.badge ? (
                    <Badge variant={resource.tone} label={resource.badge} />
                  ) : null}
                </HStack>
              </div>
            ))}
            <Text type="supporting" color="secondary">
              {view.resourcesNote}
            </Text>
          </Stack>
        </Card>
      </div>

      <Card padding={5}>
        <Stack gap={3}>
          <HStack gap={2} vAlign="center" wrap="wrap">
            <Heading level={2}>{t('errors.title')}</Heading>
            <Badge
              variant={view.errors.lastDay > 0 ? 'warning' : 'neutral'}
              label={t('errors.lastDay', {count: view.errors.lastDay})}
            />
          </HStack>
          <Text color="secondary">{t('errors.subtitle')}</Text>
          {view.errors.rows.length === 0 ? (
            <Text color="secondary">{t('errors.none')}</Text>
          ) : (
            <>
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>{t('errors.col.at')}</th>
                      <th>{t('errors.col.service')}</th>
                      <th>{t('errors.col.route')}</th>
                      <th>{t('errors.col.requestId')}</th>
                      <th>{t('errors.col.message')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.errors.rows.map((row) => (
                      <tr key={row.id}>
                        <td className={styles.muted}>{row.at}</td>
                        <td>{row.service}</td>
                        <td className={styles.mono}>{row.route}</td>
                        <td className={styles.mono}>
                          {row.requestId}
                          {row.digest ? (
                            <Text type="supporting" color="secondary">
                              {t('errors.digest', {digest: row.digest})}
                            </Text>
                          ) : null}
                        </td>
                        <td>{row.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
            </>
          )}
          <Text type="supporting" color="secondary">
            {t('errors.howToRead')}
          </Text>
        </Stack>
      </Card>
    </Stack>
  );
}
