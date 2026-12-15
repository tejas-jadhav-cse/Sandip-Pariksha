'use client';

import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {ScrollText} from 'lucide-react';
import styles from '@/components/analytics/Analytics.module.css';

/**
 * The audit log (spec §12.4).
 *
 * Read-only by construction: there is no control here that edits or deletes
 * a row, and no route behind one. A log somebody can tidy is not an audit.
 *
 * The table shows who, what, which record and from where. What actually
 * changed is in the row but not on the screen or in the export — it carries
 * whatever the change touched, including a student's personal details, and
 * this page is open to anyone with the super-admin password.
 */

export interface AuditView {
  rows: {
    id: string;
    at: string;
    actorName: string;
    actorLogin: string;
    action: string;
    entity: string;
    entityId: string | null;
    ip: string | null;
  }[];
  total: number;
  entities: string[];
  actions: string[];
  filters: {entity: string; action: string; from: string; to: string};
}

export function AuditScreen({view}: {view: AuditView}) {
  const t = useTranslations('audit');
  const router = useRouter();

  const setFilter = (key: string, value: string) => {
    const next = {...view.filters, [key]: value};
    const params = new URLSearchParams();
    for (const [name, entry] of Object.entries(next)) if (entry) params.set(name, entry);
    router.push(`/sa/audit${params.size > 0 ? `?${params}` : ''}`);
  };

  const exportParams = new URLSearchParams();
  for (const [name, entry] of Object.entries(view.filters))
    if (entry) exportParams.set(name, entry);

  return (
    <Stack gap={5} className={styles.page}>
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        <Stack gap={1}>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('subtitle')}</Text>
        </Stack>
        <Button
          as={Link}
          href={`/api/audit/export.csv${exportParams.size > 0 ? `?${exportParams}` : ''}`}
          variant="secondary"
          label={t('exportCsv')}
        />
      </HStack>

      <HStack gap={2} wrap="wrap" vAlign="end">
        <Selector
          label={t('filterEntity')}
          value={view.filters.entity}
          onChange={(value: string) => setFilter('entity', value)}
          options={[
            {value: '', label: t('allEntities')},
            ...view.entities.map((entity) => ({value: entity, label: entity})),
          ]}
        />
        <Selector
          label={t('filterAction')}
          value={view.filters.action}
          onChange={(value: string) => setFilter('action', value)}
          options={[
            {value: '', label: t('allActions')},
            ...view.actions.map((action) => ({value: action, label: action})),
          ]}
        />
        <Stack gap={1}>
          <Text type="label" as="label" id="audit-from">
            {t('from')}
          </Text>
          <input
            className={styles.dateInput}
            type="date"
            aria-labelledby="audit-from"
            value={view.filters.from}
            onChange={(event) => setFilter('from', event.target.value)}
          />
        </Stack>
        <Stack gap={1}>
          <Text type="label" as="label" id="audit-to">
            {t('to')}
          </Text>
          <input
            className={styles.dateInput}
            type="date"
            aria-labelledby="audit-to"
            value={view.filters.to}
            onChange={(event) => setFilter('to', event.target.value)}
          />
        </Stack>
      </HStack>

      {view.rows.length === 0 ? (
        <EmptyState
          icon={<ScrollText size={32} aria-hidden="true" />}
          title={t('noneTitle')}
          description={t('noneBody')}
        />
      ) : (
        <Card padding={0}>
          <div className={styles.tableScroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{t('col.at')}</th>
                  <th>{t('col.actor')}</th>
                  <th>{t('col.action')}</th>
                  <th>{t('col.entity')}</th>
                  <th>{t('col.record')}</th>
                  <th>{t('col.ip')}</th>
                </tr>
              </thead>
              <tbody>
                {view.rows.map((row) => (
                  <tr key={row.id}>
                    <td className={`${styles.muted} ${styles.nowrap}`}>{row.at}</td>
                    <td>
                      {row.actorName}
                      {row.actorLogin !== row.actorName ? (
                        <div className={`${styles.mono} ${styles.muted}`}>{row.actorLogin}</div>
                      ) : null}
                    </td>
                    <td className={styles.mono}>{row.action}</td>
                    <td>{row.entity}</td>
                    <td className={`${styles.mono} ${styles.muted}`}>{row.entityId ?? '—'}</td>
                    <td className={`${styles.mono} ${styles.muted}`}>{row.ip ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Text type="supporting" color="secondary">
        {t('showing', {shown: view.rows.length, total: view.total})}
      </Text>
    </Stack>
  );
}
