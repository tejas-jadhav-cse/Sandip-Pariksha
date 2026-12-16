import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {BackButton} from '@/components/shell/BackButton';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './Analytics.module.css';
import {BarRow, Columns, HeatRow, type Band} from './Chart';
import {FacultyNote} from './FacultyNote';

/**
 * A teacher's view of one student — design/FacultyStudentProfile.dc.html.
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
  }[];
  engagement: {label: string; activeDays: number}[];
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
    <Stack gap={4} className={styles.page}>
      <Stack gap={2}>
        <HStack gap={4} hAlign="between" vAlign="center" wrap="wrap">
          <Stack gap={1}>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <BackButton href="/f/students" label={back('students')} />
              <Heading level={1}>{view.fullName}</Heading>
              {view.blocked ? <Badge variant="error" label={t('blocked')} /> : null}
            </HStack>
            <Text type="supporting" color="secondary">
              {t('meta', {
                prn: view.prn,
                className: view.className,
                batches: view.batchNames.join(', ') || '—',
              })}
            </Text>
            <Text type="supporting" color="secondary">
              {view.lastActive ? t('lastActive', {at: view.lastActive}) : t('neverSignedIn')}
            </Text>
          </Stack>
          <HStack gap={2} wrap="wrap">
            <Button as={Link} href="/f/students" variant="secondary" label={t('manage')} />
            <Button
              as={Link}
              href={`/api/students/${view.userId}/report.xlsx`}
              variant="primary"
              label={t('exportReport')}
            />
          </HStack>
        </HStack>
      </Stack>

      <div className={styles.grid5}>
        {view.kpis.map((kpi) => (
          <Card key={kpi.key} padding={4}>
            <Stack gap={0}>
              <span className={styles.kpiLabel}>{kpi.label}</span>
              <span className={styles.kpiValueSm}>{kpi.value}</span>
              <span className={toneClass(kpi.tone)}>{kpi.note}</span>
            </Stack>
          </Card>
        ))}
      </div>

      <div className={styles.grid3}>
        <Card padding={5} className={styles.wide}>
          <Stack gap={3}>
            <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
              <Heading level={2}>{t('mastery')}</Heading>
              <div className={styles.heatLegend}>
                {(['high', 'mid', 'low', 'none'] as const).map((band) => (
                  <span key={band} className={styles.heatKey}>
                    <i className={`${styles.heatSwatch} ${bandClass(band)}`} aria-hidden="true" />
                    {t(`band.${band}`)}
                  </span>
                ))}
              </div>
            </HStack>
            {view.heat.map((chapter) => (
              <div key={chapter.code} className={styles.heatLine}>
                <span>{chapter.name}</span>
                <HeatRow cells={chapter.cells} />
                <span className={styles.strong}>
                  {chapter.accuracy === null ? '—' : `${Math.round(chapter.accuracy * 100)}%`}
                </span>
              </div>
            ))}
          </Stack>
        </Card>

        <Card padding={5}>
          <Stack gap={2}>
            <Heading level={2}>{t('questionTypes')}</Heading>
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
            {view.typeNote ? (
              <Text type="supporting" color="secondary">
                {view.typeNote}
              </Text>
            ) : null}
          </Stack>
        </Card>
      </div>

      <div className={styles.grid3}>
        <Card padding={5} className={styles.wide}>
          <Stack gap={2}>
            <Heading level={2}>{t('tests')}</Heading>
            {view.tests.length === 0 ? (
              <Text color="secondary">{t('noTests')}</Text>
            ) : (
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>{t('col.date')}</th>
                      <th>{t('col.paper')}</th>
                      <th>{t('col.type')}</th>
                      <th>{t('col.score')}</th>
                      <th>{t('col.batchAvg')}</th>
                      <th>{t('col.integrity')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.tests.map((test) => (
                      <tr key={test.id}>
                        <td className={styles.muted}>{test.date}</td>
                        <td className={styles.strong}>{test.paper}</td>
                        <td>{t(`kind.${test.kindKey}`)}</td>
                        <td className={styles.strong}>{test.score}</td>
                        <td className={styles.muted}>{test.batchAverage}</td>
                        <td>
                          {!test.isLive && test.warnings === 0 ? (
                            <span className={styles.muted}>—</span>
                          ) : (
                            <Badge
                              variant={test.warnings === 0 ? 'success' : 'warning'}
                              label={
                                test.warnings === 0
                                  ? t('noFlags')
                                  : t('flags', {count: test.warnings})
                              }
                            />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Stack>
        </Card>

        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={2}>{t('engagement')}</Heading>
            <Columns
              bars={view.engagement.map((week, index) => ({
                key: week.label,
                label: t('days', {count: week.activeDays}),
                value: week.activeDays,
                highlight: index === view.engagement.length - 1,
              }))}
              max={7}
              height={90}
              label={t('engagement')}
            />
            <Text type="supporting" color="secondary">
              {view.engagementNote}
            </Text>
            <FacultyNote userId={view.userId} initial={view.note} save={saveNote} />
          </Stack>
        </Card>
      </div>
    </Stack>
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

function toneClass(tone?: 'good' | 'warn' | 'bad'): string | undefined {
  if (tone === 'good') return styles.good;
  if (tone === 'warn') return styles.warn;
  if (tone === 'bad') return styles.bad;
  return styles.muted;
}
