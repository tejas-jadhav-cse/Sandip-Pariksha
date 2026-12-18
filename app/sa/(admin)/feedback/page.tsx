import {Role} from '@prisma/client';
import {getFormatter} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {listFeedback, pilotBatches, pilotReach, pilotSwitches} from '@/lib/feedback';
import {FeedbackScreen, type FeedbackView} from '@/components/admin/FeedbackScreen';

/** Pilot feedback, the super admin's page (Phase 2 §G7, D-140). */
export const dynamic = 'force-dynamic';

export default async function PilotFeedbackPage() {
  await requireAction('settings.manage');
  const format = await getFormatter();

  const [{enabled, faculty}, reach, batches, rows] = await Promise.all([
    pilotSwitches(),
    pilotReach(),
    pilotBatches(),
    listFeedback(),
  ]);

  const average = rows.length ? rows.reduce((sum, row) => sum + row.rating, 0) / rows.length : null;

  const view: FeedbackView = {
    enabled,
    faculty,
    reach,
    batches,
    stats: {
      total: rows.length,
      average: average === null ? '—' : format.number(average, {maximumFractionDigits: 1}),
      students: rows.filter((row) => row.role === Role.STUDENT).length,
      faculty: rows.filter((row) => row.role === Role.FACULTY).length,
    },
    rows: rows.map((row) => ({
      id: row.id,
      at: format.dateTime(row.at, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'}),
      role: row.role,
      who: row.who,
      loginId: row.loginId ?? '',
      batches: row.batches,
      rating: row.rating,
      confusing: row.confusing ?? '',
      improve: row.improve ?? '',
      page: row.page ?? '',
    })),
  };

  return <FeedbackScreen view={view} />;
}
