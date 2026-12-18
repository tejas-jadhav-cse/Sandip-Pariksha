import {getCurrentUser} from '@/lib/auth/current-user';
import {feedbackAudience} from '@/lib/feedback';

export const dynamic = 'force-dynamic';

/**
 * Should this browser show the pilot Feedback button, and with which
 * wording (Phase 2 §G7, D-140)? Asked once per page load by the button in
 * the page header; answers `{audience: null}` for everybody outside the pilot.
 */
export async function GET(): Promise<Response> {
  const audience = await feedbackAudience(await getCurrentUser());
  return Response.json({audience}, {headers: {'cache-control': 'no-store'}});
}
