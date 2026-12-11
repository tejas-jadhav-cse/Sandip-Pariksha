import {IntegrityType} from '@prisma/client';
import {getFormatter} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {flagPage} from '@/lib/analytics/flags';
import {FlagsScreen, type FlagsView} from '@/components/analytics/FlagsScreen';
import {reviewFlagAction} from './actions';

/**
 * Integrity flags (spec §12.3).
 *
 * Filters live in the URL so a teacher can keep "everything unreviewed from
 * Unit Test 3" as a link.
 */

export const dynamic = 'force-dynamic';

export default async function FlagsPage({
  searchParams,
}: {
  searchParams: Promise<{reviewed?: string; type?: string; exam?: string}>;
}) {
  await requireAction('integrity.review');
  const format = await getFormatter();
  const query = await searchParams;

  const type =
    query.type && query.type in IntegrityType ? (query.type as IntegrityType) : undefined;

  const page = await flagPage({
    reviewed: query.reviewed === 'yes' || query.reviewed === 'no' ? query.reviewed : undefined,
    type,
    liveExamId: query.exam || undefined,
  });

  const view: FlagsView = {
    rows: page.rows.map((row) => ({
      id: row.id,
      at: format.dateTime(row.at, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
      typeKey: row.type,
      duration: row.durationMs ? `${Math.round(row.durationMs / 1000)}s` : null,
      countsAsWarning: row.countsAsWarning,
      reviewed: row.reviewed,
      note: row.note,
      studentName: row.student?.fullName ?? '—',
      studentPrn: row.student?.prn ?? '',
      userId: row.student?.userId ?? null,
      paperTitle: row.paperTitle,
      liveExamTitle: row.liveExamTitle,
    })),
    total: page.total,
    unreviewed: page.unreviewed,
    liveExams: page.liveExams,
    types: Object.values(IntegrityType),
    filters: {
      reviewed: query.reviewed ?? '',
      type: query.type ?? '',
      liveExamId: query.exam ?? '',
    },
  };

  return <FlagsScreen view={view} review={reviewFlagAction} />;
}
