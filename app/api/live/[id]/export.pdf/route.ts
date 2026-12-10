import {userForAction} from '@/lib/http';
import {liveReport} from '@/lib/live/report';
import {liveContext} from '@/lib/live/runtime';
import {buildLiveReportPdf} from '@/lib/pdf/live-report';
import {getSetting} from '@/lib/settings';

/** The same report as a sheet to sign and file (spec §14.4). */

export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
): Promise<Response> {
  const {refusal} = await userForAction('liveExam.manage');
  if (refusal) return refusal;

  const {id} = await params;
  const context = await liveContext(id);
  if (!context) return Response.json({ok: false, message: 'No such exam'}, {status: 404});

  const [report, collegeName] = await Promise.all([
    liveReport(context),
    getSetting('branding.collegeName'),
  ]);

  const pdf = await buildLiveReportPdf(report, String(collegeName));

  return new Response(pdf as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${report.code}-report.pdf"`,
      'cache-control': 'no-store',
    },
  });
}
