import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './Analytics.module.css';
import {BarRow} from './Chart';

/**
 * The faculty dashboard — design/FacultyDashboard.dc.html, and
 * design/FacultyDashboardMobile.dc.html on a phone.
 *
 * Opened first thing in the morning to answer one question: what needs me
 * today. So the live exam and the alerts come before the counts, and every
 * alert is a link to the screen where it is dealt with.
 */

export interface FacultyDashboardView {
  name: string;
  today: string;
  yearLabel: string;
  students: number;
  streamSplit: string;
  activeThisWeek: number;
  activePercent: number;
  pendingChecks: number;
  pendingPapers: number;
  coveragePercent: number;
  liveToday: {
    id: string;
    title: string;
    stateKey: string;
    meta: string;
    present: number;
    allowed: number;
  } | null;
  alerts: {key: string; tone: 'error' | 'warning'; text: string; href: string}[];
  queue: {paperId: string; title: string; batches: string; pending: number}[];
  coverage: {code: string; name: string; slots: number; questions: number; thin: boolean}[];
}

export async function FacultyDashboardScreen({view}: {view: FacultyDashboardView}) {
  const t = await getTranslations('faculty');

  const kpis = [
    {
      key: 'students',
      label: t('kpi.students'),
      value: view.students,
      note: view.streamSplit,
    },
    {
      key: 'active',
      label: t('kpi.active'),
      value: view.activeThisWeek,
      note: t('kpi.activeNote', {percent: view.activePercent}),
    },
    {
      key: 'checks',
      label: t('kpi.pending'),
      value: view.pendingChecks,
      note: t('kpi.pendingNote', {papers: view.pendingPapers}),
    },
    {
      key: 'coverage',
      label: t('kpi.coverage'),
      value: `${view.coveragePercent}%`,
      note: t('kpi.coverageNote'),
    },
  ];

  return (
    <Stack gap={5} className={styles.page}>
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        <Stack gap={1}>
          <Heading level={1}>{t('greeting', {name: view.name})}</Heading>
          <Text color="secondary">{t('todayLine', {date: view.today, year: view.yearLabel})}</Text>
        </Stack>
        <HStack gap={2} wrap="wrap">
          <Button as={Link} href="/f/students" variant="secondary" label={t('importStudents')} />
          <Button as={Link} href="/f/questions" variant="secondary" label={t('uploadQuestions')} />
          <Button as={Link} href="/f/live/new" variant="primary" label={t('createLive')} />
        </HStack>
      </HStack>

      <div className={styles.grid4}>
        {kpis.map((kpi) => (
          <Card key={kpi.key} padding={4}>
            <Stack gap={1}>
              <span className={styles.kpiLabel}>{kpi.label}</span>
              <span className={styles.kpiValue}>{kpi.value}</span>
              <Text type="supporting" color="secondary">
                {kpi.note}
              </Text>
            </Stack>
          </Card>
        ))}
      </div>

      <div className={styles.grid3}>
        {view.liveToday ? (
          <section className={`${styles.hero} ${styles.wide}`}>
            <Stack gap={4}>
              <HStack gap={3} hAlign="between" vAlign="start" wrap="wrap">
                <Stack gap={2}>
                  <HStack gap={2}>
                    <Badge variant="warning" label={t(`state.${view.liveToday.stateKey}`)} />
                  </HStack>
                  <Heading level={2} color="inherit">
                    {view.liveToday.title}
                  </Heading>
                  <span className={styles.heroMuted}>{view.liveToday.meta}</span>
                </Stack>
                <Stack className={styles.onDark}>
                  <Button
                    as={Link}
                    href={`/f/live/${view.liveToday.id}`}
                    variant="primary"
                    label={t('openControlRoom')}
                  />
                </Stack>
              </HStack>
              <Stack gap={1}>
                <HStack gap={3} hAlign="between" wrap="wrap">
                  <Text color="inherit">
                    {t('presentOf', {
                      present: view.liveToday.present,
                      allowed: view.liveToday.allowed,
                    })}
                  </Text>
                  <span className={styles.heroMuted}>
                    {t('notJoined', {
                      count: Math.max(0, view.liveToday.allowed - view.liveToday.present),
                    })}
                  </span>
                </HStack>
                {/* How full the hall is, as the design draws it. On the dark
                    card the track and the fill need their own colours: the
                    light-surface tokens disappear here. */}
                <div
                  className={styles.heroTrack}
                  role="meter"
                  aria-valuenow={view.liveToday.present}
                  aria-valuemin={0}
                  aria-valuemax={view.liveToday.allowed}
                  aria-label={t('presentOf', {
                    present: view.liveToday.present,
                    allowed: view.liveToday.allowed,
                  })}
                >
                  <div
                    className={styles.heroFill}
                    style={{
                      width: `${
                        view.liveToday.allowed > 0
                          ? Math.round((view.liveToday.present / view.liveToday.allowed) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </Stack>
            </Stack>
          </section>
        ) : null}

        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={2}>{t('alerts')}</Heading>
            {view.alerts.length === 0 ? (
              <Text color="secondary">{t('noAlerts')}</Text>
            ) : (
              view.alerts.map((alert) => (
                <HStack key={alert.key} gap={2} vAlign="start">
                  <span
                    className={styles.alertDot}
                    style={{
                      background:
                        alert.tone === 'error' ? 'var(--color-error)' : 'var(--color-warning)',
                    }}
                    aria-hidden="true"
                  />
                  <AstryxLink href={alert.href}>{alert.text}</AstryxLink>
                </HStack>
              ))
            )}
          </Stack>
        </Card>
      </div>

      <div className={styles.grid2}>
        <Card padding={5}>
          <Stack gap={3}>
            <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
              <Heading level={2}>{t('queueTitle')}</Heading>
              {view.queue.length > 0 ? (
                <AstryxLink href="/f/checking">{t('startChecking')}</AstryxLink>
              ) : null}
            </HStack>
            {view.queue.length === 0 ? (
              <Text color="secondary">{t('queueEmpty')}</Text>
            ) : (
              <div className={styles.tableScroll}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>{t('col.paper')}</th>
                      <th>{t('col.stream')}</th>
                      <th>{t('col.toCheck')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.queue.map((paper) => (
                      <tr key={paper.paperId}>
                        <td className={styles.strong}>{paper.title}</td>
                        <td className={styles.muted}>{paper.batches}</td>
                        <td className={styles.strong}>{paper.pending}</td>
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
            <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
              <Heading level={2}>{t('coverageTitle')}</Heading>
              <Text type="supporting" color="secondary">
                {t('coverageNote')}
              </Text>
            </HStack>
            {view.coverage.map((chapter) => (
              <BarRow
                key={chapter.code}
                label={chapter.name}
                value={chapter.slots}
                caption={chapter.slots > 0 ? t('roadmapUp') : t('roadmapMissing')}
                trailing={t('questions', {count: chapter.questions})}
              />
            ))}
          </Stack>
        </Card>
      </div>
    </Stack>
  );
}
