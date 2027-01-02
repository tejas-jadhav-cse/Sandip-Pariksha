import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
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
import type {LiveCardKind} from '@/lib/analytics/live-card';
import {LIVE_STATE_TONE} from '@/lib/ui/status-tone';
import {ReportsTable} from '@/components/live/ReportsScreen';
import type {ReportRow} from '@/lib/live/reports';
import {LinkedStatTile} from './LinkedStatTile';

/**
 * The faculty dashboard — design/FacultyDashboard.dc.html, and
 * design/FacultyDashboardMobile.dc.html on a phone — on the Astryx dashboard
 * template (D-137).
 *
 * Opened first thing in the morning to answer one question: what needs me
 * today. So the live exam and the alerts come before the counts, and every
 * alert, tile and queue row is a link to the screen where it is dealt with.
 */

export interface FacultyDashboardView {
  greeting: string;
  today: string;
  yearLabel: string;
  students: number;
  streamSplit: string;
  activeThisWeek: number;
  activePercent: number;
  pendingChecks: number;
  pendingPapers: number;
  coveragePercent: number;
  /** What the live-exam card shows (pickLiveCard), or nothing open at all. */
  liveCard: {
    kind: LiveCardKind;
    id: string;
    title: string;
    stateKey: keyof typeof LIVE_STATE_TONE;
    meta: string;
    /** A line saying the exam needs ending or rescheduling, for a stale one. */
    note: string | null;
    present: number;
    allowed: number;
  } | null;
  alerts: {key: string; tone: 'error' | 'warning'; text: string; href: string}[];
  queue: {
    paperId: string;
    title: string;
    stream: string;
    meta: string;
    pending: number;
    href: string;
  }[];
  coverage: {code: string; name: string; hasRoadmap: boolean; questions: number; thin: boolean}[];
  thinTarget: number;
  /** The latest finished live exams and where each report stands (D-173). */
  reports: ReportRow[];
}

export async function FacultyDashboardScreen({view}: {view: FacultyDashboardView}) {
  const t = await getTranslations('faculty');
  const live = view.liveCard;
  // Before an exam opens, nobody can have joined: the count is who may.
  const showsPresence = live ? live.kind === 'now' || live.stateKey === 'LOBBY' : false;

  return (
    <PageFrame
      width="wide"
      title={view.greeting}
      subtitle={t('todayLine', {date: view.today, year: view.yearLabel})}
      actions={
        <>
          {/* Straight into the import and the upload, not just their pages. */}
          <Button href="/f/students?open=import" variant="secondary" label={t('importStudents')} />
          <Button
            href="/f/questions?open=import"
            variant="secondary"
            label={t('uploadQuestions')}
          />
          <Button href="/f/live/new" variant="primary" label={t('createLive')} />
        </>
      }
    >
      {/* --- The counts: the scorecard template's tiles, each a link ------ */}
      <Grid columns={{minWidth: 220, max: 4}} gap={4}>
        <LinkedStatTile
          href="/f/students"
          linkLabel={t('kpi.studentsLink', {count: view.students})}
          label={t('kpi.students')}
          value={view.students}
          hint={view.streamSplit}
        />
        <LinkedStatTile
          href="/f/students?status=active"
          linkLabel={t('kpi.activeLink', {count: view.activeThisWeek})}
          label={t('kpi.active')}
          value={view.activeThisWeek}
          hint={t('kpi.activeNote', {percent: view.activePercent})}
        />
        <LinkedStatTile
          href="/f/checking"
          linkLabel={t('kpi.pendingLink', {count: view.pendingChecks})}
          label={t('kpi.pending')}
          value={view.pendingChecks}
          hint={t('kpi.pendingNote', {papers: view.pendingPapers})}
        />
        <LinkedStatTile
          href="/f/roadmaps"
          linkLabel={t('kpi.coverageLink', {percent: view.coveragePercent})}
          label={t('kpi.coverage')}
          value={`${view.coveragePercent}%`}
          hint={t('kpi.coverageNote')}
        />
      </Grid>

      {/* --- The live exam and the alerts ---------------------------------- */}
      <Grid columns={{minWidth: 320, max: live ? 2 : 1}} gap={6}>
        {live ? (
          <PageSection title={t(`liveCard.${live.kind}`)}>
            <Card padding={5}>
              <VStack gap={4}>
                <HStack gap={4} hAlign="between" vAlign="start" wrap="wrap">
                  <VStack gap={2}>
                    <HStack gap={2}>
                      <Badge
                        variant={LIVE_STATE_TONE[live.stateKey]}
                        label={t(`state.${live.stateKey}`)}
                      />
                    </HStack>
                    <Heading level={3}>{live.title}</Heading>
                    <Text color="secondary">{live.meta}</Text>
                    {live.note ? (
                      <HStack gap={2} vAlign="center">
                        <StatusDot variant="warning" label={t('alertSoon')} />
                        <Text>{live.note}</Text>
                      </HStack>
                    ) : null}
                  </VStack>
                  <Button
                    href={`/f/live/${live.id}`}
                    variant="primary"
                    label={t('openControlRoom')}
                  />
                </HStack>
                {showsPresence ? (
                  <VStack gap={2}>
                    <HStack gap={3} hAlign="between" wrap="wrap">
                      <Text weight="medium">
                        {t('presentOf', {present: live.present, allowed: live.allowed})}
                      </Text>
                      <Text color="secondary">
                        {t('notJoined', {count: Math.max(0, live.allowed - live.present)})}
                      </Text>
                    </HStack>
                    {/* How full the hall is, as the design draws it. */}
                    <ProgressBar
                      value={live.present}
                      max={Math.max(live.allowed, 1)}
                      variant="success"
                      label={t('presentOf', {present: live.present, allowed: live.allowed})}
                      isLabelHidden
                    />
                  </VStack>
                ) : (
                  <Text color="secondary">{t('liveCard.allowed', {count: live.allowed})}</Text>
                )}
              </VStack>
            </Card>
          </PageSection>
        ) : null}

        <PageSection title={t('alerts')}>
          <Card padding={view.alerts.length === 0 ? 5 : 2}>
            {view.alerts.length === 0 ? (
              <Text color="secondary">{t('noAlerts')}</Text>
            ) : (
              <List hasDividers density="compact">
                {view.alerts.map((alert) => (
                  <ListItem
                    key={alert.key}
                    href={alert.href}
                    align="first-line"
                    // A node, not a string: a string label is cut to one line
                    // with an ellipsis, and an alert has to be read whole.
                    label={<Text>{alert.text}</Text>}
                    startContent={
                      <StatusDot
                        variant={alert.tone}
                        label={alert.tone === 'error' ? t('alertUrgent') : t('alertSoon')}
                      />
                    }
                  />
                ))}
              </List>
            )}
          </Card>
        </PageSection>
      </Grid>

      {/* --- Reports of finished live exams --------------------------------- */}
      {view.reports.length > 0 ? (
        <PageSection
          title={t('reportsTitle')}
          description={t('reportsNote')}
          actions={<AstryxLink href="/f/reports">{t('allReports')}</AstryxLink>}
        >
          <Card padding={2}>
            <ReportsTable rows={view.reports} />
          </Card>
        </PageSection>
      ) : null}

      {/* --- The checking queue and roadmap coverage ----------------------- */}
      <Grid columns={{minWidth: 320, max: 2}} gap={6}>
        <PageSection
          title={t('queueTitle')}
          actions={
            view.queue.length > 0 ? (
              <AstryxLink href="/f/checking">{t('startChecking')}</AstryxLink>
            ) : null
          }
        >
          <Card padding={view.queue.length === 0 ? 5 : 2}>
            {view.queue.length === 0 ? (
              <Text color="secondary">{t('queueEmpty')}</Text>
            ) : (
              <Table density="compact" dividers="rows" hasHover>
                <TableHeader>
                  <TableRow>
                    <TableHeaderCell>{t('col.paper')}</TableHeaderCell>
                    <TableHeaderCell>{t('col.course')}</TableHeaderCell>
                    <TableHeaderCell>{t('col.toCheck')}</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {view.queue.map((paper) => (
                    <TableRow key={paper.paperId}>
                      <TableCell>
                        {/* The row's link (Astryx: a link in the main cell). */}
                        <VStack gap={0}>
                          <AstryxLink href={paper.href} color="primary" weight="medium">
                            {paper.title}
                          </AstryxLink>
                          <Text type="supporting" color="secondary">
                            {paper.meta}
                          </Text>
                        </VStack>
                      </TableCell>
                      <TableCell>
                        <Text color="secondary">{paper.stream}</Text>
                      </TableCell>
                      <TableCell>
                        <Text weight="medium">{paper.pending}</Text>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </PageSection>

        <PageSection
          title={t('coverageTitle')}
          description={t('coverageNote', {target: view.thinTarget})}
        >
          <Card padding={view.coverage.length === 0 ? 5 : 2}>
            {view.coverage.length === 0 ? (
              <Text color="secondary">{t('coverageEmpty')}</Text>
            ) : (
              <List hasDividers density="compact">
                {view.coverage.map((chapter) => (
                  <ListItem
                    key={chapter.code}
                    label={<Text>{chapter.name}</Text>}
                    endContent={
                      <HStack gap={2} vAlign="center" wrap="wrap" hAlign="end">
                        <Badge
                          variant={chapter.hasRoadmap ? 'green' : 'neutral'}
                          label={chapter.hasRoadmap ? t('roadmapUp') : t('roadmapMissing')}
                        />
                        {/* Under 60 approved questions a mock can come up
                            short (spec §12.3): red, the error tone. */}
                        <Badge
                          variant={chapter.thin ? 'red' : 'neutral'}
                          label={t('questionsOf', {
                            count: chapter.questions,
                            target: view.thinTarget,
                          })}
                        />
                      </HStack>
                    }
                  />
                ))}
              </List>
            )}
          </Card>
        </PageSection>
      </Grid>
    </PageFrame>
  );
}
