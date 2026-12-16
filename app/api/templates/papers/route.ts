import {getCurrentUser} from '@/lib/auth/current-user';
import {can} from '@/lib/rbac';
import {PAPER_TEMPLATE_FILENAME, buildPaperTemplate} from '@/lib/templates/questions';

/**
 * The model paper / PYQ workbook (D-126): the question bank template with a
 * Section column, built from the same definition the importer reads.
 */
export async function GET(): Promise<Response> {
  const me = await getCurrentUser();
  if (!can(me, 'papers.manage')) {
    return new Response('Not allowed', {status: 403});
  }

  const workbook = await buildPaperTemplate();
  return new Response(workbook as BodyInit, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${PAPER_TEMPLATE_FILENAME}"`,
      'cache-control': 'no-store',
    },
  });
}
