import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {getFormatter, getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {studentProfile} from '@/lib/analytics/profile';
import {questionsToCheck} from '@/lib/checking/service';
import {prisma} from '@/lib/prisma';
import {can} from '@/lib/rbac';
import {studentFilterOptions} from '@/lib/students/service';
import {accuracyBand} from '@/lib/analytics/readiness';
import {KIND_LABEL} from '@/lib/analytics/home';
import {getSetting} from '@/lib/settings';
import {
  StudentProfileScreen,
  type StudentProfileView,
} from '@/components/analytics/StudentProfileScreen';
import {saveFacultyNoteAction} from './actions';

/**
 * Student analytics (spec §14.2, design/FacultyStudentProfile.dc.html).
 *
 * The route has existed since M3 because the students table links every name
 * here; this is what it was waiting for.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{id: string}>;
}): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  const {id} = await params;
  const student = await prisma.studentProfile.findUnique({
    where: {userId: id},
    select: {fullName: true},
  });
  return {title: student ? t('student', {name: student.fullName}) : t('students')};
}

export default async function StudentProfilePage({params}: {params: Promise<{id: string}>}) {
  const me = await requireAction('analytics.viewAll');
  const {id} = await params;

  const t = await getTranslations('profile');
  const format = await getFormatter();

  const [profile, showRank, options, account, links] = await Promise.all([
    studentProfile(id),
    getSetting('analytics.showRank'),
    studentFilterOptions(),
    prisma.user.findUnique({where: {id}, select: {lockedUntil: true}}),
    prisma.batchStudent.findMany({
      where: {studentId: id},
      select: {batch: {select: {id: true, name: true}}},
    }),
  ]);
  if (!profile) notFound();

  // Where each test row leads (finding: rows went nowhere). There is no
  // faculty view of one student's answers, so: a paper still waiting on
  // Q7/Q8 opens its checking view, a live exam its control room, a model
  // paper or PYQ its preview; the integrity pill opens that attempt's flags.
  const tests = profile.analytics.attempts.slice(0, 12);
  const pendingPapers = [
    ...new Set(tests.filter((attempt) => attempt.manualPending).map((a) => a.paperId)),
  ];
  const checkingHref = new Map<string, string>();
  for (const paperId of pendingPapers) {
    const questions = await questionsToCheck(paperId);
    const first = questions.find((question) => question.remaining > 0);
    if (first) checkingHref.set(paperId, `/f/checking/${paperId}/${first.questionId}`);
  }
  const testHref = (attempt: (typeof tests)[number]): string | null =>
    (attempt.manualPending ? checkingHref.get(attempt.paperId) : undefined) ??
    (attempt.liveExamId ? `/f/live/${attempt.liveExamId}` : null) ??
    (attempt.kind === 'MODEL' || attempt.kind === 'PYQ' ? `/f/papers/${attempt.paperId}` : null);

  const {analytics, header} = profile;
  const pct = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)}%`);

  const weakestWithBatch = analytics.types
    .filter((type) => type.accuracy !== null)
    .map((type) => ({type, batch: profile.batchTypes.get(type.type) ?? null}))
    .filter((entry) => entry.batch !== null)
    .sort((a, b) => a.type.accuracy! - b.type.accuracy!)[0];

  const view: StudentProfileView = {
    userId: header.userId,
    prn: header.prn,
    fullName: header.fullName,
    className: `${header.streamName} ${header.division}`,
    batchNames: header.batchNames,
    lastActive: header.lastActiveAt
      ? format.dateTime(header.lastActiveAt, {day: 'numeric', month: 'short', year: 'numeric'})
      : null,
    blocked: header.blocked,
    actions: {
      locked: (account?.lockedUntil?.getTime() ?? 0) > Date.now(),
      batches: options.batches,
      memberOf: links.map((link) => link.batch),
      streams: options.streams,
      mayIssuePasswords: can(me, 'students.issuePassword'),
      mayViewAs: can(me, 'user.impersonate'),
    },
    kpis: [
      {
        key: 'readiness',
        label: t('kpi.readiness'),
        value: `${analytics.readiness.score} / 100`,
        note: t('kpi.readinessNote'),
      },
      {
        key: 'mock',
        label: t('kpi.avgMock'),
        value:
          analytics.mockAverage === null
            ? '—'
            : `${format.number(analytics.mockAverage, {maximumFractionDigits: 0})} / 80`,
        note:
          profile.batchMockAverage === null
            ? t('kpi.noBatch')
            : showRank && profile.rank
              ? t('kpi.rank', {position: profile.rank.position, of: profile.rank.of})
              : t('kpi.batchAvg', {
                  average: format.number(profile.batchMockAverage, {maximumFractionDigits: 0}),
                }),
      },
      {
        key: 'syllabus',
        label: t('kpi.syllabus'),
        value: `${Math.round(analytics.readiness.syllabusAttempted)}%`,
        note: t('kpi.syllabusNote', {
          done: analytics.conceptsAttempted,
          total: analytics.conceptsTotal,
        }),
      },
      {
        key: 'live',
        label: t('kpi.live'),
        value: `${analytics.liveAttended} / ${Math.max(analytics.liveAllowed, analytics.liveAttended)}`,
        note: t('kpi.liveNote'),
      },
      {
        key: 'flags',
        label: t('kpi.flags'),
        value: `${analytics.integrityFlags}`,
        note: analytics.integrityFlags === 0 ? t('kpi.flagsNone') : t('kpi.flagsSome'),
        tone: analytics.integrityFlags === 0 ? ('good' as const) : ('warn' as const),
      },
    ],
    heat: analytics.chapters.map((chapter) => ({
      code: chapter.code,
      name: `${chapter.number} ${chapter.name}`,
      accuracy: chapter.accuracy,
      cells: chapter.concepts.map((concept) => ({
        key: concept.code,
        title: t('cell', {
          name: concept.name,
          value: concept.accuracy === null ? t('notTried') : pct(concept.accuracy),
        }),
        band: concept.band,
      })),
    })),
    types: analytics.types.map((type) => ({
      label: type.label,
      accuracy: type.accuracy,
      band: accuracyBand(type.accuracy),
      batch: profile.batchTypes.get(type.type) ?? null,
    })),
    typeNote: weakestWithBatch
      ? t('typeNote', {
          label: weakestWithBatch.type.label,
          batch: Math.round(weakestWithBatch.batch! * 100),
          student: Math.round(weakestWithBatch.type.accuracy! * 100),
        })
      : null,
    tests: tests.map((attempt) => {
      const batchAverage = profile.batchByPaper.get(attempt.paperId) ?? null;
      return {
        id: attempt.id,
        date: format.dateTime(attempt.at, {day: '2-digit', month: 'short'}),
        paper: attempt.paperTitle,
        kindKey: KIND_LABEL[attempt.kind],
        score: attempt.manualPending
          ? t('scorePending', {score: attempt.scoreAuto ?? 0, total: attempt.totalMarks})
          : `${attempt.scoreTotal ?? 0} / ${attempt.totalMarks}`,
        batchAverage:
          batchAverage === null
            ? '—'
            : `${format.number(batchAverage, {maximumFractionDigits: 0})} / ${attempt.totalMarks}`,
        warnings: attempt.warnings,
        isLive: attempt.liveExamId !== null,
        href: testHref(attempt),
        flagsHref: attempt.warnings > 0 ? `/f/flags?attempt=${attempt.id}&reviewed=all` : null,
      };
    }),
    // Each column by the day its week starts; the count is already above it.
    engagement: profile.engagement.map((week, index, weeks) => ({
      key: week.label,
      label:
        index === weeks.length - 1
          ? t('thisWeek')
          : format.dateTime(week.from, {day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata'}),
      activeDays: week.activeDays,
    })),
    engagementNote: t('engagementNote', {
      practice: profile.practiceTests,
      hour:
        profile.activeHour === null
          ? t('noHour')
          : t('hourRange', {from: profile.activeHour, to: (profile.activeHour + 2) % 24}),
    }),
    note: profile.facultyNote ?? '',
  };

  return <StudentProfileScreen view={view} saveNote={saveFacultyNoteAction} />;
}
