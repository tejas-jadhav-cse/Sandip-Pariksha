import {redirect} from 'next/navigation';
import type {AreaName} from '../rbac';
import {mayEnter} from '../rbac';
import {type CurrentUser, getCurrentUser} from './current-user';
import {isViewAsClosedPath} from './view-as-policy';

/**
 * The guard every signed-in layout runs (spec §6, §16).
 *
 * It answers one of three ways:
 *   redirect   not signed in, blocked, or owing a password change
 *   denied     signed in, but this area belongs to another role
 *   allowed    carry on, with the user
 *
 * Denial is returned rather than thrown so the layout can render the message
 * at the URL the person asked for.
 *
 * A layout guard is a boundary for *rendering*, not for data: Next still
 * executes the page below it. Server actions and route handlers must call
 * `can()` again before they read or write anything.
 */
export type GuardResult = {allowed: true; user: CurrentUser} | {allowed: false; user: CurrentUser};

export async function guardArea(area: AreaName, path: string): Promise<GuardResult> {
  const user = await getCurrentUser();

  if (!user) redirect(`/login?next=${encodeURIComponent(path)}`);
  if (user.status === 'BLOCKED') redirect('/login?error=blocked');
  if (user.mustChangePassword) redirect('/change-password');

  // The exam screen and the live lobby stay closed while a super admin is
  // viewing as someone (lib/auth/view-as-policy.ts): refused here, before
  // the page reads the paper, as well as by the `(exam)` layout.
  if (user.viewAs && isViewAsClosedPath(path)) return {allowed: false, user};

  return mayEnter(user.role, area) ? {allowed: true, user} : {allowed: false, user};
}
