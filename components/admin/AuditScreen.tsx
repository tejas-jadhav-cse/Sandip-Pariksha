'use client';

import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {DateInput} from '@astryxdesign/core/DateInput';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {ScrollText} from 'lucide-react';
import {PageFrame} from '@/components/layout/PageFrame';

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
 *
 * On the Astryx table-filter template (D-137): filters over the table, the
 * export in the header.
 */

/** The YYYY-MM-DD string Astryx's DateInput takes. */
type DateValue = React.ComponentProps<typeof DateInput>['value'];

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
    <PageFrame
      width="wide"
      title={t('title')}
      subtitle={t('subtitle')}
      actions={
        <Button
          href={`/api/audit/export.csv${exportParams.size > 0 ? `?${exportParams}` : ''}`}
          variant="secondary"
          label={t('exportCsv')}
        />
      }
    >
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
        <DateInput
          label={t('from')}
          value={(view.filters.from || undefined) as DateValue}
          onChange={(value) => setFilter('from', value ?? '')}
          hasClear
        />
        <DateInput
          label={t('to')}
          value={(view.filters.to || undefined) as DateValue}
          onChange={(value) => setFilter('to', value ?? '')}
          hasClear
        />
      </HStack>

      {view.rows.length === 0 ? (
        <EmptyState
          icon={<ScrollText size={32} aria-hidden="true" />}
          title={t('noneTitle')}
          description={t('noneBody')}
        />
      ) : (
        <VStack gap={2}>
          <Card padding={2}>
            <Table density="compact" dividers="rows" hasHover>
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>{t('col.at')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.actor')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.action')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.entity')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.record')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.ip')}</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Text color="secondary">{row.at}</Text>
                    </TableCell>
                    <TableCell>
                      <VStack gap={0}>
                        <Text>{row.actorName}</Text>
                        {row.actorLogin !== row.actorName ? (
                          <Text type="code" color="secondary">
                            {row.actorLogin}
                          </Text>
                        ) : null}
                      </VStack>
                    </TableCell>
                    <TableCell>
                      <Text type="code">{row.action}</Text>
                    </TableCell>
                    <TableCell>{row.entity}</TableCell>
                    <TableCell>
                      <Text type="code" color="secondary">
                        {row.entityId ?? '—'}
                      </Text>
                    </TableCell>
                    <TableCell>
                      <Text type="code" color="secondary">
                        {row.ip ?? '—'}
                      </Text>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <Text type="supporting" color="secondary">
            {t('showing', {shown: view.rows.length, total: view.total})}
          </Text>
        </VStack>
      )}
    </PageFrame>
  );
}
