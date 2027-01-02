import {mimeForLogoKey} from '@/lib/branding-logo';
import {getBranding} from '@/lib/branding';
import {auditExport, userForAction} from '@/lib/http';
import {examReport} from '@/lib/live/reports';
import {buildExamReportPdf} from '@/lib/pdf/exam-report';
import {getObject} from '@/lib/s3';
import {getSetting} from '@/lib/settings';

/**
 * The academic report of a live exam (D-173). `?view=1` opens it in the
 * browser, to read or print; otherwise it downloads.
 *
 * Refused until the exam has ended and every Q7/Q8 answer that counts is
 * marked: a report with unfinished totals must not reach anybody's desk.
 */

export async function GET(
  request: Request,
  {params}: {params: Promise<{id: string}>},
): Promise<Response> {
  const {user, refusal} = await userForAction('liveExam.manage');
  if (refusal) return refusal;

  const {id} = await params;
  const result = await examReport(id);
  if (!result) return Response.json({ok: false, message: 'No such exam'}, {status: 404});
  if (!result.ok) {
    return Response.json(
      {ok: false, state: result.state, message: 'The report is not ready yet'},
      {status: 409},
    );
  }

  const branding = await getBranding();
  const pdf = await buildExamReportPdf(result.report, {
    collegeName: branding.collegeName,
    appName: branding.appName,
    logo: await logo(),
  });

  await auditExport(user, 'live-exam-report.pdf', 'LiveExam', id);

  const disposition = new URL(request.url).searchParams.has('view') ? 'inline' : 'attachment';
  return new Response(pdf as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `${disposition}; filename="${result.report.code}-report.pdf"`,
      'cache-control': 'no-store',
    },
  });
}

/** The uploaded college logo, when there is one that can be read. */
async function logo(): Promise<{data: Uint8Array; mime: string} | null> {
  const key: string = await getSetting('branding.logoKey');
  if (!key) return null;
  try {
    return {data: await getObject(key), mime: mimeForLogoKey(key)};
  } catch {
    return null;
  }
}
