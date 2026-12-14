import {studentContext} from '@/lib/attempts/context';
import {paletteSearch} from '@/lib/analytics/palette-search';
import {userForAction} from '@/lib/http';

/**
 * The search pop-up's results (v2 §1.2).
 *
 * A GET with the query in the URL, read-only, scoped to the signed-in
 * student. It is not logged — neither the query nor that a search happened.
 */

export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  const {user, refusal} = await userForAction('tests.take');
  if (refusal) return refusal;

  const context = await studentContext(user);
  if (!context || !context.standardIsLive) return Response.json({hits: []});

  const query = new URL(request.url).searchParams.get('q') ?? '';
  const hits = await paletteSearch(context, user.student?.streamCode ?? '', query);

  return Response.json({hits}, {headers: {'Cache-Control': 'no-store'}});
}
