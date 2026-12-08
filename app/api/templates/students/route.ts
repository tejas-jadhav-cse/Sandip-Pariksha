import {getCurrentUser} from '@/lib/auth/current-user';
import {can} from '@/lib/rbac';
import {STUDENT_TEMPLATE_FILENAME, buildStudentImportTemplate} from '@/lib/templates/students';

/**
 * The student import template (spec §13.5).
 *
 * Built on request from the same definition the importer validates against, so
 * the file a teacher fills in can never be a version behind the parser.
 */
export async function GET(): Promise<Response> {
  const me = await getCurrentUser();
  if (!can(me, 'students.manage')) {
    return new Response('Not allowed', {status: 403});
  }

  const workbook = await buildStudentImportTemplate();
  return new Response(workbook as BodyInit, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${STUDENT_TEMPLATE_FILENAME}"`,
      'cache-control': 'no-store',
    },
  });
}
