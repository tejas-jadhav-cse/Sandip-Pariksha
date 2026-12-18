import {auditExport, userForAction} from '@/lib/http';
import {feedbackCsv, listFeedback} from '@/lib/feedback';

export const dynamic = 'force-dynamic';

/** Every pilot feedback answer as CSV, for the super admin (Phase 2 §G7). */
export async function GET(): Promise<Response> {
  const {user, refusal} = await userForAction('settings.manage');
  if (refusal) return refusal;

  const rows = await listFeedback();
  await auditExport(user, 'pilot-feedback.csv', 'Feedback', null, {rows: rows.length});

  return new Response(feedbackCsv(rows), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="pilot-feedback-${new Date().toISOString().slice(0, 10)}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
