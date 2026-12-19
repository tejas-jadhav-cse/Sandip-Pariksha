import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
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
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {Text} from '@astryxdesign/core/Text';
import {BackLink} from '@/components/layout/BackLink';
import {StudentProfileActions} from '@/components/students/StudentProfileActions';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';
import styles from './Analytics.module.css';
import {BarRow, Columns, type Band} from './Chart';
import {FacultyNote} from './FacultyNote';
import {HeatCells} from './HeatCells';

/**
 * A teacher's view of one student — design/FacultyStudentProfile.dc.html, on
 * the Astryx detail-page template (D-137).
 *
 * The heat-map is the centre of it: one cell per concept, so a teacher can
 * see at a glance that a student is fine on web designing and lost in PHP
 * without reading a single number. Every cell carries its name and
 * percentage in its label, because a chart that only speaks in colour is one
 * a colour-blind teacher cannot read.
 */

export interface StudentProfileView {
  userId: string;
  prn: string;
  fullName: string;
  className: string;
  batchNames: string[];
  lastActive: string | null;
  blocked: boolean;
  /** What the header's actions need (spec §14.2). */
  actions: {
    locked: boolean;
    batches: {id: string; name: string}[];
    memberOf: {id: string; name: string}[];
    streams: {code: string; name: string}[];
    mayIssuePasswords: boolean;
    /** The super admin's "View as" (spec §12.4). */
    mayViewAs: boolean;
  };
  kpis: {
    key: string;
    label: string;
    value: string;
    note: string;
    tone?: 'good' | 'warn' | 'bad';
  }[];
  heat: {
    code: string;
    name: string;
    accuracy: number | null;
    cells: {key: string; title: string; band: Band}[];
  }[];
  types: {label: string; accuracy: number | null; band: Band; batch: number | null}[];
  typeNote: string | null;
  tests: {
    id: string;
    date: string;
    paper: string;
    kindKey: string;
    score: string;
    batchAverage: string;
    warnings: number;
    isLive: boolean;
    /** Where the row leads, if anywhere a teacher can open exists. */
    href: string | null;
    /** That attempt's integrity flags, when it has any. */
    flagsHref: string | null;
  }[];
  engagement: {key: string; label: string; activeDays: number}[];
  engagementNote: string;
  note: string;
}

export async function StudentProfileScreen({
  view,
  saveNote,
}: {
  view: StudentProfileView;
  saveNote: (userId: string, note: string) => Promise<{ok: boolean}>;
}) {
  const t = await getTranslations('profile');
  const back = await getTranslations('back');

  return (
    <PageFrame
      width="wide"
      before={<BackLink href="/f/students" label={back('students')} />}
      title={view.fullName}
      subtitle={t('meta', {
        prn: view.prn,
        className: view.className,
        batches: view.batchNames.join(', ') || '—',
      })}
      meta={
        <>
          {view.blocked ? <Badge variant="red" label={t('blocked')} /> : null}
          {view.actions.locked ? <Badge variant="orange" label={t('locked')} /> : null}
          <Text type="supporting" color="secondary">
            {view.lastActive ? t('lastActive', {at: view.lastActive}) : t('neverSignedIn')}
          </Text>
        </>
      }
      actions={
        <StudentProfileActions
          userId={view.userId}
          fullName={view.fullName}
          blocked={view.blocked}
          locked={view.actions.locked}
          batches={view.actions.batches}
          memberOf={view.actions.memberOf}
          streams={view.actions.streams}
          mayIssuePasswords={view.actions.mayIssuePasswords}
          reportHref={`/api/students/${view.userId}/report.xlsx`}
          viewAsHref={view.actions.mayViewAs ? `/sa/view-as?user=${view.userId}` : undefined}
        />
      }
    >
      {/* --- The counts --------------------------------------------------- */}
      <Grid columns={{minWidth: 200, max: 5}} gap={4}>
        {view.kpis.map((kpi) => (
          <StatTile
            key={kpi.key}
            label={kpi.label}
            value={kpi.value}
            hint={kpi.note}
            media={
              kpi.tone === 'warn' || kpi.tone === 'bad' ? (
                <StatusDot variant={kpi.tone === 'bad' ? 'error' : 'warning'} label={kpi.note} />
              ) : undefined
            }
          />
        ))}
      </Grid>

      {/* --- Concept mastery: the heat-map --------------------------------- */}
      <PageSection
        title={t('mastery')}
        actions={
          <HStack gap={3} wrap="wrap" vAlign="center">
            {(['high', 'mid', 'low', 'none'] as const).map((band) => (
              <HStack key={band} as="span" gap={1} vAlign="center">
                <i className={`${styles.heatSwatch} ${bandClass(band)}`} aria-hidden="true" />
                <Text type="supporting" color="secondary">
                  {t(`band.${band}`)}
                </Text>
              </HStack>
            ))}
          </HStack>
        }
      >
        <Card padding={5}>
          <VStack gap={3}>
            {view.heat.map((chapter) => (
              <div key={chapter.code} className={styles.heatLine}>
                <Text>{chapter.name}</Text>
                <HeatCells cells={chapter.cells} />
                <Text weight="semibold">
                  {chapter.accuracy === null ? '—' : `${Math.round(chapter.accuracy * 100)}%`}
                </Text>
              </div>
            ))}
          </VStack>
        </Card>
      </PageSection>

      {/* --- Question types and engagement --------------------------------- */}
      <Grid columns={{minWidth: 320, max: 2}} gap={6}>
        <PageSection title={t('questionTypes')} description={view.typeNote ?? undefined}>
          <Card padding={5}>
            <VStack gap={3}>
              {view.types.map((type) => (
                <BarRow
                  key={type.label}
                  label={type.label}
                  value={type.accuracy ?? 0}
                  band={type.band}
                  caption={
                    type.batch === null
                      ? undefined
                      : t('batchIs', {percent: Math.round(type.batch * 100)})
                  }
                  trailing={type.accuracy === null ? '—' : `${Math.round(type.accuracy * 100)}%`}
                />
              ))}
            </VStack>
          </Card>
        </PageSection>

        <PageSection title={t('engagement')} description={view.engagementNote}>
          <Card padding={5}>
            <VStack gap={4}>
              <Columns
                bars={view.engagement.map((week, index) => ({
                  key: week.key,
                  label: week.label,
                  value: week.activeDays,
                  highlight: index === view.engagement.length - 1,
                }))}
                max={7}
                height={90}
                label={t('engagement')}
              />
              <FacultyNote userId={view.userId} initial={view.note} save={saveNote} />
            </VStack>
          </Card>
        </PageSection>
      </Grid>

      {/* --- Every test and live exam -------------------------------------- */}
      <PageSection title={t('tests')}>
        <Card padding={view.tests.length === 0 ? 5 : 2}>
          {view.tests.length === 0 ? (
            <Text color="secondary">{t('noTests')}</Text>
          ) : (
            <Table density="compact" dividers="rows" hasHover>
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>{t('col.date')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.paper')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.type')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.score')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.batchAvg')}</TableHeaderCell>
                  <TableHeaderCell>{t('col.integrity')}</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {view.tests.map((test) => (
                  <TableRow key={test.id}>
                    <TableCell>
                      <Text color="secondary">{test.date}</Text>
                    </TableCell>
                    <TableCell>
                      {test.href ? (
                        <AstryxLink href={test.href} color="primary" weight="medium">
                          {test.paper}
                        </AstryxLink>
                      ) : (
                        <Text weight="medium">{test.paper}</Text>
                      )}
                    </TableCell>
                    <TableCell>{t(`kind.${test.kindKey}`)}</TableCell>
                    <TableCell>
                      <Text weight="medium">{test.score}</Text>
                    </TableCell>
                    <TableCell>
                      <Text color="secondary">{test.batchAverage}</Text>
                    </TableCell>
                    <TableCell>
                      {!test.isLive && test.warnings === 0 ? (
                        <Text color="secondary">—</Text>
                      ) : test.flagsHref ? (
                        <AstryxLink
                          href={test.flagsHref}
                          label={t('openFlags', {count: test.warnings})}
                        >
                          <Badge variant="yellow" label={t('flags', {count: test.warnings})} />
                        </AstryxLink>
                      ) : (
                        <Badge variant="green" label={t('noFlags')} />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      </PageSection>
    </PageFrame>
  );
}

function bandClass(band: Band): string | undefined {
  // The legend's swatches reuse the heat-map's own classes.
  return (
    {
      high: styles.bandHigh,
      mid: styles.bandMid,
      low: styles.bandLow,
      none: styles.bandNone,
    } as const
  )[band];
}
