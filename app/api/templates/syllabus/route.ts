import {getCurrentUser} from '@/lib/auth/current-user';
import {can} from '@/lib/rbac';
import {SYLLABUS_TEMPLATE_FILENAME, buildSyllabusTemplate} from '@/lib/templates/syllabus';

/**
 * The syllabus template (spec §13.1) — super admin only, like the import it
 * feeds. Built on request from the same definition the importer answers to.
 */
export async function GET(): Promise<Response> {
  const me = await getCurrentUser();
  if (!can(me, 'syllabus.manage')) {
    return new Response('Not allowed', {status: 403});
  }

  const workbook = await buildSyllabusTemplate();
  return new Response(workbook as BodyInit, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${SYLLABUS_TEMPLATE_FILENAME}"`,
      'cache-control': 'no-store',
    },
  });
}
