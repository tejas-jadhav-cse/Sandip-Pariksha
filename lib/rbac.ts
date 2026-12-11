import {Role} from '@prisma/client';

/**
 * Role-based access control — spec §6, transcribed capability by capability.
 *
 * `can()` is pure and synchronous so it can be called anywhere: a server
 * action, a route handler, a layout guard, or a client component deciding
 * whether to render a button. **Rendering is not a check.** Every server
 * action and route handler must call it again before it writes anything; a
 * hidden button is a courtesy, not a boundary (spec §16).
 *
 * The matrix below is the single source of truth. Tests assert it cell by
 * cell against §6, so adding a capability without deciding who holds it fails
 * the build rather than defaulting to "allowed".
 */

export const ACTIONS = [
  // Super admin only
  'faculty.manage',
  'syllabus.manage',
  'academicYear.manage',
  'settings.manage',
  'audit.viewAll',
  'user.impersonate',
  'system.manage',

  // Super admin and faculty
  'students.manage',
  'students.setClass',
  'students.issuePassword',
  'batches.manage',
  'content.manage',
  'structure.manage',
  'roadmaps.read',
  'roadmaps.manage',
  'questions.manage',
  'questions.approve',
  'papers.manage',
  'liveExam.manage',
  'liveExam.run',
  'checking.manage',
  'analytics.viewAll',
  'integrity.review',
  'announcements.manage',

  // Faculty only
  'audit.viewOwn',
  'tests.preview',

  // Student only
  'tests.take',
  'analytics.viewOwn',
  'student.setOwnClass',
] as const;

export type Action = (typeof ACTIONS)[number];

type Matrix = Record<Action, readonly Role[]>;

const SA = Role.SUPER_ADMIN;
const FAC = Role.FACULTY;
const STU = Role.STUDENT;

/**
 * Who may do what. An empty list means nobody — `student.setOwnClass` is
 * listed explicitly because spec §1 calls it out as a hard business rule:
 * "A student cannot change their own standard, stream, division or batch."
 * Naming it keeps the prohibition testable instead of implicit.
 */
const MATRIX: Matrix = {
  'faculty.manage': [SA],
  'syllabus.manage': [SA],
  'academicYear.manage': [SA],
  'settings.manage': [SA],
  'audit.viewAll': [SA],
  'user.impersonate': [SA],
  'system.manage': [SA],

  'students.manage': [SA, FAC],
  'students.setClass': [SA, FAC],
  'students.issuePassword': [SA, FAC],
  'batches.manage': [SA, FAC],
  'content.manage': [SA, FAC],
  // The School › Class › Course › Subject tree is a teacher's to shape
  // (M10A §2.1); only schools themselves are the super admin's.
  'structure.manage': [SA, FAC],
  'roadmaps.read': [SA, FAC, STU],
  'roadmaps.manage': [SA, FAC],
  'questions.manage': [SA, FAC],
  'questions.approve': [SA, FAC],
  'papers.manage': [SA, FAC],
  'liveExam.manage': [SA, FAC],
  'liveExam.run': [SA, FAC],
  'checking.manage': [SA, FAC],
  'analytics.viewAll': [SA, FAC],
  'integrity.review': [SA, FAC],
  'announcements.manage': [SA, FAC],

  'audit.viewOwn': [FAC],
  'tests.preview': [FAC],

  'tests.take': [STU],
  'analytics.viewOwn': [STU],
  'student.setOwnClass': [],
};

/** The minimum a check needs to know about the actor. */
export interface Actor {
  id: string;
  role: Role;
  status?: 'ACTIVE' | 'BLOCKED';
}

/**
 * Some capabilities are scoped to the actor's own data. `analytics.viewOwn`
 * is the one §6 names: a student sees their own analytics and nobody else's.
 */
export interface Resource {
  /** The user the resource belongs to, when it belongs to one. */
  ownerId?: string;
}

export function can(actor: Actor | null | undefined, action: Action, resource?: Resource): boolean {
  if (!actor) return false;
  // A blocked account keeps its role but loses every capability (spec §6).
  if (actor.status === 'BLOCKED') return false;

  const allowed = MATRIX[action];
  if (!allowed?.includes(actor.role)) return false;

  if (action === 'analytics.viewOwn' && resource?.ownerId) {
    return resource.ownerId === actor.id;
  }

  return true;
}

/** Every action the role holds — handy for tests and for debugging a denial. */
export function actionsFor(role: Role): Action[] {
  return ACTIONS.filter((action) => MATRIX[action].includes(role));
}

// ---------------------------------------------------------------------------
// Route areas
// ---------------------------------------------------------------------------

/** The three signed-in areas of the app (spec §12). */
export const AREAS = {
  student: {prefix: '/s', roles: [STU] as const},
  faculty: {prefix: '/f', roles: [FAC, SA] as const},
  superAdmin: {prefix: '/sa', roles: [SA] as const},
} as const;

export type AreaName = keyof typeof AREAS;

export function mayEnter(role: Role, area: AreaName): boolean {
  return (AREAS[area].roles as readonly Role[]).includes(role);
}

/** Where a role lands after signing in, and where "go home" points. */
export function homePathFor(role: Role): string {
  switch (role) {
    case Role.STUDENT:
      return '/s';
    case Role.FACULTY:
      return '/f';
    case Role.SUPER_ADMIN:
      return '/sa';
    default:
      return '/login';
  }
}
