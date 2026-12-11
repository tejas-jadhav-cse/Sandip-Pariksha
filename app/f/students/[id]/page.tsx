import {notFound} from 'next/navigation';
import {getFormatter, getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {studentProfile} from '@/lib/analytics/profile';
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

export default async function StudentProfilePage({params}: {params: Promise<{id: string}>}) {
  await requireAction('analytics.viewAll');
  const {id} = await params;

  const t = await getTranslations('profile');
  const format = await getFormatter();

  const [profile, showRank] = await Promise.all([
    studentProfile(id),
    getSetting('analytics.showRank'),
  ]);
  if (!profile) notFound();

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
    tests: analytics.attempts.slice(0, 12).map((attempt) => {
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
      };
    }),
    engagement: profile.engagement,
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
