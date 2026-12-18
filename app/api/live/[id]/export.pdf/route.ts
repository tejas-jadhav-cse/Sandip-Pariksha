import {auditExport, userForAction} from '@/lib/http';
import {liveReport} from '@/lib/live/report';
import {liveContext} from '@/lib/live/runtime';
import {buildLiveReportPdf} from '@/lib/pdf/live-report';
import {getBranding} from '@/lib/branding';

/** The same report as a sheet to sign and file (spec §14.4). */

export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
): Promise<Response> {
  const {user, refusal} = await userForAction('liveExam.manage');
  if (refusal) return refusal;

  const {id} = await params;
  const context = await liveContext(id);
  if (!context) return Response.json({ok: false, message: 'No such exam'}, {status: 404});

  const [report, branding] = await Promise.all([liveReport(context), getBranding()]);

  const pdf = await buildLiveReportPdf(report, `${branding.collegeName} · ${branding.appName}`);

  await auditExport(user, 'live-exam-results.pdf', 'LiveExam', id);

  return new Response(pdf as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${report.code}-report.pdf"`,
      'cache-control': 'no-store',
    },
  });
}
