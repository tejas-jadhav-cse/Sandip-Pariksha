'use client';

import {useState, useTransition} from 'react';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {FileInput} from '@astryxdesign/core/FileInput';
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
import {StatTile} from '@/components/layout/StatTile';
import {type ErpCheckState, checkErpAction} from '@/app/f/readiness/actions';

/**
 * The ERP import check (Phase 2 §G6): pick the department's CSV or Excel
 * export, see every problem before anything is created. Nothing is stored;
 * the real import stays on Students.
 */

const DOT = {error: 'error', warning: 'warning', info: 'neutral'} as const;
const SHOWN_ROWS = 50;

export function ErpCheckPanel() {
  const t = useTranslations('readiness.erp');
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<ErpCheckState | null>(null);
  const [pending, startTransition] = useTransition();

  const result = state?.ok ? state.result : undefined;

  return (
    <VStack gap={4}>
      <Card padding={5}>
        <VStack gap={3}>
          <FileInput
            label={t('file')}
            description={t('fileHint')}
            accept=".csv,.xlsx"
            maxSize={5 * 1024 * 1024}
            value={file}
            onChange={(files) => {
              setFile(Array.isArray(files) ? (files[0] ?? null) : files);
              setState(null);
            }}
          />
          <HStack gap={3} vAlign="center" wrap="wrap">
            <Button
              variant="primary"
              label={pending ? t('checking') : t('check')}
              isDisabled={!file || pending}
              onClick={() =>
                startTransition(async () => {
                  if (!file) return;
                  const form = new FormData();
                  form.append('file', file);
                  setState(await checkErpAction(form));
                })
              }
            />
            <Text type="supporting" color="secondary">
              {t('nothingCreated')}
            </Text>
          </HStack>
        </VStack>
      </Card>

      {state && !state.ok ? (
        <Banner status="error" collapsible={false} title={t(`failed.${state.message ?? 'unreadable'}`)} />
      ) : null}

      {result ? (
        <VStack gap={4}>
          <Banner
            status={
              result.issues.some((issue) => issue.severity === 'error')
                ? 'error'
                : result.issues.some((issue) => issue.severity === 'warning')
                  ? 'warning'
                  : 'success'
            }
            collapsible={false}
            title={t('summary', {
              file: state?.fileName ?? '',
              errors: result.issues.filter((issue) => issue.severity === 'error').length,
              warnings: result.issues.filter((issue) => issue.severity === 'warning').length,
            })}
          />

          <Grid columns={{minWidth: 160, max: 4}} gap={4}>
            <StatTile label={t('tiles.rows')} value={result.totalRows} />
            <StatTile label={t('tiles.create')} value={result.wouldCreate} />
            <StatTile label={t('tiles.update')} value={result.wouldUpdate} hint={t('tiles.updateHint')} />
            <StatTile label={t('tiles.skipped')} value={result.errorRows.length} />
          </Grid>

          {result.issues.length > 0 ? (
            <Card padding={0}>
              <List hasDividers>
                {result.issues.map((issue, index) => (
                  <ListItem
                    key={`${issue.key}-${index}`}
                    align="first-line"
                    startContent={<StatusDot variant={DOT[issue.severity]} label={t(`severity.${issue.severity}`)} />}
                    label={<Text>{t(`issue.${issue.key}`, issue.values)}</Text>}
                    description={
                      issue.rows.length > 0 ? (
                        <Text type="supporting" color="secondary">
                          {t('rows', {rows: issue.rows.join(', ')})}
                        </Text>
                      ) : undefined
                    }
                  />
                ))}
              </List>
            </Card>
          ) : null}

          {result.errorRows.length > 0 ? (
            <Card padding={0}>
              <Table density="compact" dividers="rows">
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>{t('col.row')}</TableHeaderCell>
                    <TableHeaderCell>{t('col.prn')}</TableHeaderCell>
                    <TableHeaderCell>{t('col.name')}</TableHeaderCell>
                    <TableHeaderCell>{t('col.problem')}</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.errorRows.slice(0, SHOWN_ROWS).map((row) => (
                    <TableRow key={row.rowNumber}>
                      <TableCell>{row.rowNumber}</TableCell>
                      <TableCell>
                        <Text type="code">{row.prn ?? '—'}</Text>
                      </TableCell>
                      <TableCell>{row.fullName ?? '—'}</TableCell>
                      <TableCell>{row.problems.join('; ')}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          ) : null}
          {result.errorRows.length > SHOWN_ROWS ? (
            <Text type="supporting" color="secondary">
              {t('moreRows', {count: result.errorRows.length - SHOWN_ROWS})}
            </Text>
          ) : null}
        </VStack>
      ) : null}
    </VStack>
  );
}
