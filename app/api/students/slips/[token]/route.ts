import type {NextRequest} from 'next/server';
import {AUDIT, audit} from '@/lib/audit';
import {getCurrentUser} from '@/lib/auth/current-user';
import {slipBranding} from '@/lib/branding';
import {buildCredentialListPdf, buildLoginSlipsPdf} from '@/lib/pdf/slips';
import {can} from '@/lib/rbac';
import {readSlipBatch} from '@/lib/students/slip-batch';

/**
 * Downloads the slips for a batch of freshly issued passwords (spec §13.6).
 *
 * `?format=list` gives the one-row-per-student credential list instead of the
 * cut-up slips. The token is single-use in spirit — it lives for fifteen
 * minutes — and only the teacher who issued the passwords may download it, so
 * a shared link is worth nothing to anyone else.
 */
export async function GET(
  request: NextRequest,
  {params}: {params: Promise<{token: string}>},
): Promise<Response> {
  const me = await getCurrentUser();
  if (!can(me, 'students.issuePassword')) return new Response('Not allowed', {status: 403});

  const {token} = await params;
  const batch = await readSlipBatch(token);
  if (!batch) {
    return new Response('Those passwords are no longer available. Reset them to print again.', {
      status: 404,
    });
  }
  if (batch.issuedById !== me?.id) return new Response('Not allowed', {status: 403});

  const branding = await slipBranding();
  const asList = request.nextUrl.searchParams.get('format') === 'list';

  const pdf = asList
    ? await buildCredentialListPdf(batch.students, branding, batch.heading)
    : await buildLoginSlipsPdf(batch.students, branding);

  await audit({
    actorId: me.id,
    action: AUDIT.slipsPrinted,
    entity: 'User',
    entityId: me.id,
    // The PRNs, not just a count: Launch readiness counts, per division, who
    // has had their credentials handed out (Phase 2 G6, D-139). Never the
    // passwords — those exist only in the PDF.
    after: {
      students: batch.students.length,
      format: asList ? 'list' : 'slips',
      prns: batch.students.map((student) => student.prn),
    },
  });

  const name = asList ? 'credential-list.pdf' : 'login-slips.pdf';
  return new Response(pdf as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${name}"`,
      // Printed credentials must never sit in a shared browser cache.
      'cache-control': 'no-store, no-cache, must-revalidate, private',
    },
  });
}
