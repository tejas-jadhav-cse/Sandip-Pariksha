import {getFormatter, getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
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
import {SECTION_CODES} from '@/lib/engine/blueprint';
import type {CoverageCell} from '@/lib/engine/paper';
import type {CheckKey, CheckResult, Level, ReadinessFacts} from '@/lib/readiness/evaluate';
import {PAPERS_NEEDED} from '@/lib/readiness/evaluate';
import type {LoadTestRecord} from '@/lib/readiness/load-test';
import {ErpCheckPanel} from './ErpCheckPanel';
import {LoadTestForm} from './LoadTestForm';

/**
 * Launch readiness (Phase 2 §G6, D-139): the brief's checklist, green, amber
 * or red, each item linking to the screen that fixes it; the question bank's
 * shortfall as a heat table; the load test record; the ERP import check.
 *
 * The super admin sees everything and records the load test. Faculty see the
 * same checks read-only, with links only to screens they can use.
 */

const DOT: Record<Level, 'success' | 'warning' | 'error'> = {
  green: 'success',
  amber: 'warning',
  red: 'error',
};

/** Where each check is fixed, and whether a teacher can go there. */
const FIX: Record<CheckKey, {href: string | null; faculty: boolean}> = {
  structure: {href: '/f/structure', faculty: true},
  roadmaps: {href: '/f/roadmaps', faculty: true},
  questions: {href: '/f/questions', faculty: true},
  papers: {href: '/f/papers', faculty: true},
  students: {href: '/f/students', faculty: true},
  faculty: {href: '/sa/faculty', faculty: false},
  rehearsal: {href: '/f/live/new', faculty: true},
  backups: {href: '/sa/backups', faculty: false},
  // Recorded further down this page.
  loadTest: {href: null, faculty: false},
};

export interface ReadinessScreenProps {
  role: 'superAdmin' | 'faculty';
  level: Level;
  checks: CheckResult[];
  facts: ReadinessFacts;
  loadTest: LoadTestRecord | null;
  canImport: boolean;
}

const ISO = /^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/;

export async function ReadinessScreen({role, level, checks, facts, loadTest, canImport}: ReadinessScreenProps) {
  const t = await getTranslations('readiness');
  const tBackups = await getTranslations('backups');
  const format = await getFormatter();

  const when = (value: string) =>
    format.dateTime(new Date(value), value.length > 10
      ? {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'}
      : {day: 'numeric', month: 'short', year: 'numeric'});
  const values = (raw: Record<string, string | number> = {}) =>
    Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [k, typeof v === 'string' && ISO.test(v) ? when(v) : v]),
    );

  const counts = {
    green: checks.filter((c) => c.level === 'green').length,
    amber: checks.filter((c) => c.level === 'amber').length,
    red: checks.filter((c) => c.level === 'red').length,
  };

  return (
    <PageFrame
      title={t('title')}
      subtitle={role === 'faculty' ? t('subtitleFaculty') : t('subtitle')}
      meta={<Badge variant={DOT[level]} label={t(`overall.${level}`)} />}
      width="default"
    >
      <Grid columns={{minWidth: 200, max: 3}} gap={4}>
        <StatTile label={t('tiles.green')} value={counts.green} hint={t('tiles.of', {total: checks.length})} />
        <StatTile label={t('tiles.amber')} value={counts.amber} hint={t('tiles.amberHint')} />
        <StatTile label={t('tiles.red')} value={counts.red} hint={t('tiles.redHint')} />
      </Grid>

      <PageSection title={t('checklist')} description={t('checklistHint')}>
        <Card padding={0}>
          <List hasDividers>
            {checks.map((check) => {
              const fix = FIX[check.key];
              const showFix = fix.href !== null && (role === 'superAdmin' || fix.faculty);
              return (
                <ListItem
                  key={check.key}
                  align="first-line"
                  startContent={<StatusDot variant={DOT[check.level]} label={t(`level.${check.level}`)} />}
                  label={
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Text weight="semibold">{t(`check.${check.key}.title`)}</Text>
                      <Text type="supporting" color="secondary">
                        {t(`check.${check.key}.rule`, {papers: PAPERS_NEEDED})}
                      </Text>
                    </HStack>
                  }
                  description={
                    <VStack gap={1}>
                      {check.details.map((detail, index) => (
                        <HStack key={`${detail.key}-${index}`} gap={2} vAlign="center">
                          <StatusDot variant={DOT[detail.level]} label={t(`level.${detail.level}`)} />
                          <Text type="supporting">
                            {t(
                              `detail.${detail.key}`,
                              values(
                                detail.key === 'backupNotOk'
                                  ? {state: tBackups(`state.${String(detail.values?.state)}.title`)}
                                  : detail.values,
                              ),
                            )}
                          </Text>
                        </HStack>
                      ))}
                    </VStack>
                  }
                  endContent={
                    showFix ? (
                      <Button
                        href={fix.href ?? undefined}
                        variant={check.level === 'green' ? 'ghost' : 'secondary'}
                        size="sm"
                        label={check.level === 'green' ? t('open') : t('fix')}
                      />
                    ) : null
                  }
                />
              );
            })}
          </List>
        </Card>
      </PageSection>

      {facts.courses.flatMap((course) =>
        course.subjects
          .filter((subject) => subject.coverage && subject.coverage.length > 0)
          .map((subject) => (
            <PageSection
              key={subject.subjectId}
              title={t('bank.title', {course: course.label, subject: subject.subjectName})}
              description={t('bank.hint', {papers: PAPERS_NEEDED})}
            >
              <CoverageTable
                chapters={subject.chapters}
                coverage={subject.coverage!}
                labels={{chapter: t('bank.chapter'), none: t('bank.none')}}
              />
            </PageSection>
          )),
      )}

      {role === 'superAdmin' ? (
        <PageSection title={t('loadTest.title')} description={t('loadTest.hint')}>
          <LoadTestForm current={loadTest ? {...loadTest, at: when(loadTest.at)} : null} />
        </PageSection>
      ) : null}

      {canImport ? (
        <PageSection title={t('erp.title')} description={t('erp.hint')}>
          <ErpCheckPanel />
        </PageSection>
      ) : null}
    </PageFrame>
  );
}

/** Chapters down, sections across; each cell "have / need" for three papers. */
function CoverageTable({
  chapters,
  coverage,
  labels,
}: {
  chapters: {code: string; number: number; name: string}[];
  coverage: CoverageCell[];
  labels: {chapter: string; none: string};
}) {
  const sections = SECTION_CODES.filter((code) => coverage.some((cell) => cell.section === code));
  const cellOf = new Map(coverage.map((cell) => [`${cell.chapterCode}|${cell.section}`, cell]));

  return (
    <Card padding={0}>
      <Table density="compact" dividers="rows">
        <TableHeader>
          <TableRow>
            <TableHeaderCell>{labels.chapter}</TableHeaderCell>
            {sections.map((code) => (
              <TableHeaderCell key={code}>{code}</TableHeaderCell>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {chapters.map((chapter) => (
            <TableRow key={chapter.code}>
              <TableCell>
                <Text>
                  {chapter.number}. {chapter.name}
                </Text>
              </TableCell>
              {sections.map((code) => {
                const cell = cellOf.get(`${chapter.code}|${code}`);
                if (!cell) {
                  return (
                    <TableCell key={code}>
                      <Text color="secondary" type="supporting">
                        {labels.none}
                      </Text>
                    </TableCell>
                  );
                }
                const variant =
                  cell.have >= cell.need ? 'success' : cell.have >= cell.perPaper ? 'warning' : 'error';
                return (
                  <TableCell key={code}>
                    <Badge variant={variant} label={`${Math.min(cell.have, cell.need)}/${cell.need}`} />
                  </TableCell>
                );
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
