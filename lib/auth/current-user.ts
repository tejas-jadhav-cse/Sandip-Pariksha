import {cache} from 'react';
import {redirect} from 'next/navigation';
import {type Role, UserStatus} from '@prisma/client';
import {type Action, type Actor, can} from '../rbac';
import {readSession} from './session';
import {type ViewAsInfo, viewAsTargetFor} from './view-as';
import {touchActive} from '../health/active';

/**
 * The signed-in user for the current request.
 *
 * Wrapped in React's `cache`, so a layout, its page and any server component
 * below share one database read per request rather than one each.
 */
export interface CurrentUser extends Actor {
  role: Role;
  loginId: string;
  status: 'ACTIVE' | 'BLOCKED';
  mustChangePassword: boolean;
  uiLanguage: string;
  hasTotp: boolean;
  /** Display name: the student's or faculty member's, else the login id. */
  name: string;
  student: {
    prn: string;
    fullName: string;
    division: string;
    rollNo: string | null;
    streamCode: string;
    /** The course: "Science". The class is separate (M10A §2.1). */
    streamName: string;
    /** The class: "12th". */
    className: string;
    standardNumber: number;
    /** False for Std 11 until the NEP syllabus lands: every content area shows
     * "Coming soon" (spec §1, §2.5). */
    standardIsLive: boolean;
  } | null;
  faculty: {facultyId: string; name: string} | null;
  /**
   * Set while a super admin is viewing the app as this person (spec §6,
   * §12.4): who is really looking. Everything else on this object is the
   * person being looked at. Read-only — see lib/auth/view-as.ts.
   */
  viewAs?: ViewAsInfo | null;
}

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await readSession();
  if (!session) return null;

  const {user} = session;
  // A soft-deleted account must not be able to keep using a live cookie.
  if (user.deletedAt) return null;

  // Counted on the System page as active now (G4.3). Not awaited. While
  // viewing as someone it is still the super admin who is here.
  touchActive(user.id);

  // A super admin viewing as a student or teacher sees that person — on a
  // read the middleware has stamped, and never inside a server action.
  const viewAs = await viewAsTargetFor(session);
  if (viewAs) {
    return {
      ...toCurrentUser(viewAs.target),
      // The person's own pages, not the forced password change they owe:
      // the super admin cannot make it for them, and it would hide the rest.
      mustChangePassword: false,
      viewAs: viewAs.info,
    };
  }

  return toCurrentUser(user);
});

type UserRow = NonNullable<Awaited<ReturnType<typeof readSession>>>['user'];

function toCurrentUser(user: UserRow): CurrentUser {
  return {
    id: user.id,
    role: user.role,
    loginId: user.loginId,
    status: user.status === UserStatus.BLOCKED ? 'BLOCKED' : 'ACTIVE',
    mustChangePassword: user.mustChangePassword,
    uiLanguage: user.uiLanguage,
    hasTotp: Boolean(user.totpSecret),
    name: user.student?.fullName ?? user.faculty?.name ?? user.loginId,
    student: user.student
      ? {
          prn: user.student.prn,
          fullName: user.student.fullName,
          division: user.student.division,
          rollNo: user.student.rollNo,
          streamCode: user.student.stream.code,
          streamName: user.student.stream.name,
          className: user.student.stream.standard.name || `${user.student.stream.standard.number}`,
          standardNumber: user.student.stream.standard.number,
          standardIsLive: user.student.stream.standard.isLive,
        }
      : null,
    faculty: user.faculty ? {facultyId: user.faculty.facultyId, name: user.faculty.name} : null,
    viewAs: null,
  };
}

/**
 * Requires a signed-in, active user whose password is current.
 *
 * Redirects rather than throwing: `next` carries the page they wanted so the
 * sign-in form can send them straight back. A forced password change wins over
 * everything (spec §12.1) — `mustChangePassword` means no other page opens.
 */
export async function requireUser(next?: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
  if (user.status === 'BLOCKED') redirect('/login?error=blocked');
  if (user.mustChangePassword) redirect('/change-password');
  return user;
}

/** Thrown when a signed-in user asks for something their role does not hold. */
export class ForbiddenError extends Error {
  constructor(public readonly action: Action) {
    super(`Not allowed: ${action}`);
    this.name = 'ForbiddenError';
  }
}

/**
 * The check every server action opens with (spec §6, §16).
 *
 * A layout guard decides what renders; it is not a boundary for data, because
 * a server action is its own entry point and can be posted to directly. So
 * each one asks again, by capability rather than by role, and the answer comes
 * from the one matrix in `lib/rbac.ts`.
 */
export async function requireAction(action: Action): Promise<CurrentUser> {
  const user = await requireUser();
  if (!can(user, action)) throw new ForbiddenError(action);
  return user;
}
