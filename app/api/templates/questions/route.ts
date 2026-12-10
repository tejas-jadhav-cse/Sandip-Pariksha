import {getCurrentUser} from '@/lib/auth/current-user';
import {can} from '@/lib/rbac';
import {QUESTION_TEMPLATE_FILENAME, buildQuestionTemplate} from '@/lib/templates/questions';

/**
 * The question-bank workbook (spec §13.2).
 *
 * Built on request from `lib/questions/definition.ts` — the same definition the
 * importer validates against — so the file a teacher fills in and the rules it
 * is judged by cannot come apart.
 */
export async function GET(): Promise<Response> {
  const me = await getCurrentUser();
  if (!can(me, 'questions.manage')) {
    return new Response('Not allowed', {status: 403});
  }

  const workbook = await buildQuestionTemplate();
  return new Response(workbook as BodyInit, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${QUESTION_TEMPLATE_FILENAME}"`,
      'cache-control': 'no-store',
    },
  });
}
