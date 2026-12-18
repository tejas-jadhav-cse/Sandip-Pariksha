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
import {StatTile} from '@/components/layout/StatTile';
import {BarRow} from './Chart';

/**
 * The faculty dashboard — design/FacultyDashboard.dc.html, and
 * design/FacultyDashboardMobile.dc.html on a phone — on the Astryx dashboard
 * template (D-137).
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
  const live = view.liveToday;

  return (
    <PageFrame
      width="wide"
      title={t('greeting', {name: view.name})}
      subtitle={t('todayLine', {date: view.today, year: view.yearLabel})}
      actions={
        <>
          <Button href="/f/students" variant="secondary" label={t('importStudents')} />
          <Button href="/f/questions" variant="secondary" label={t('uploadQuestions')} />
          <Button href="/f/live/new" variant="primary" label={t('createLive')} />
        </>
      }
    >
      {/* --- The counts: the scorecard template's tiles ------------------- */}
      <Grid columns={{minWidth: 220, max: 4}} gap={4}>
        <StatTile label={t('kpi.students')} value={view.students} hint={view.streamSplit} />
        <StatTile
          label={t('kpi.active')}
          value={view.activeThisWeek}
          hint={t('kpi.activeNote', {percent: view.activePercent})}
        />
        <StatTile
          label={t('kpi.pending')}
          value={view.pendingChecks}
          hint={t('kpi.pendingNote', {papers: view.pendingPapers})}
        />
        <StatTile
          label={t('kpi.coverage')}
          value={`${view.coveragePercent}%`}
          hint={t('kpi.coverageNote')}
        />
      </Grid>

      {/* --- Today's live exam and the alerts ------------------------------ */}
      <Grid columns={{minWidth: 320, max: live ? 2 : 1}} gap={6}>
        {live ? (
          <PageSection title={t('liveTodayTitle')}>
            <Card padding={5}>
              <VStack gap={4}>
                <HStack gap={4} hAlign="between" vAlign="start" wrap="wrap">
                  <VStack gap={2}>
                    <HStack gap={2}>
                      <Badge variant="warning" label={t(`state.${live.stateKey}`)} />
                    </HStack>
                    <Heading level={3}>{live.title}</Heading>
                    <Text color="secondary">{live.meta}</Text>
                  </VStack>
                  <Button
                    href={`/f/live/${live.id}`}
                    variant="primary"
                    label={t('openControlRoom')}
                  />
                </HStack>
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
                    label={alert.text}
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
                    <TableHeaderCell>{t('col.stream')}</TableHeaderCell>
                    <TableHeaderCell>{t('col.toCheck')}</TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {view.queue.map((paper) => (
                    <TableRow key={paper.paperId}>
                      <TableCell>
                        <Text weight="medium">{paper.title}</Text>
                      </TableCell>
                      <TableCell>
                        <Text color="secondary">{paper.batches}</Text>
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

        <PageSection title={t('coverageTitle')} description={t('coverageNote')}>
          <Card padding={5}>
            <VStack gap={4}>
              {view.coverage.map((chapter) => (
                <BarRow
                  key={chapter.code}
                  label={chapter.name}
                  value={chapter.slots}
                  caption={chapter.slots > 0 ? t('roadmapUp') : t('roadmapMissing')}
                  trailing={t('questions', {count: chapter.questions})}
                />
              ))}
            </VStack>
          </Card>
        </PageSection>
      </Grid>
    </PageFrame>
  );
}
