import {Role} from '@prisma/client';
import {describe, expect, it} from 'vitest';
import {
  ACTIONS,
  type Action,
  type Actor,
  actionsFor,
  can,
  homePathFor,
  mayEnter,
} from '../../lib/rbac';

/**
 * Spec §6's capability table, cell by cell.
 *
 * The table is small and the cost of a wrong cell is high — a student reading
 * another student's analytics, or a faculty member changing a blueprint — so
 * it is asserted exhaustively rather than sampled. The last test fails if an
 * action is ever added without a row here, which is the point: a new
 * capability must be a decision, not a default.
 */

const sa: Actor = {id: 'sa-1', role: Role.SUPER_ADMIN};
const faculty: Actor = {id: 'fac-1', role: Role.FACULTY};
const student: Actor = {id: 'stu-1', role: Role.STUDENT};

/** [action, superAdmin, faculty, student] — straight from the §6 table. */
const TABLE: [Action, boolean, boolean, boolean][] = [
  ['faculty.manage', true, false, false],
  ['syllabus.manage', true, false, false],
  ['academicYear.manage', true, false, false],
  ['settings.manage', true, false, false],
  ['audit.viewAll', true, false, false],
  ['user.impersonate', true, false, false],
  ['system.manage', true, false, false],

  ['students.manage', true, true, false],
  ['students.setClass', true, true, false],
  ['students.issuePassword', true, true, false],
  ['batches.manage', true, true, false],
  ['content.manage', true, true, false],
  // Students read the published roadmaps; faculty also see their own drafts,
  // which the routes check separately on the document's status.
  ['structure.manage', true, true, false],
  ['roadmaps.read', true, true, true],
  ['roadmaps.manage', true, true, false],
  ['questions.manage', true, true, false],
  ['questions.approve', true, true, false],
  ['papers.manage', true, true, false],
  ['liveExam.manage', true, true, false],
  ['liveExam.run', true, true, false],
  ['checking.manage', true, true, false],
  ['analytics.viewAll', true, true, false],
  ['integrity.review', true, true, false],
  ['announcements.manage', true, true, false],

  ['audit.viewOwn', false, true, false],
  ['tests.preview', false, true, false],

  ['tests.take', false, false, true],
  ['analytics.viewOwn', false, false, true],

  // Spec §1, a hard business rule: a student can never change their own
  // standard, stream, division or batch. Nobody holds this action.
  ['student.setOwnClass', false, false, false],
];

describe('the §6 capability matrix', () => {
  it.each(TABLE)('%s', (action, forSa, forFaculty, forStudent) => {
    expect(can(sa, action)).toBe(forSa);
    expect(can(faculty, action)).toBe(forFaculty);
    expect(can(student, action, {ownerId: student.id})).toBe(forStudent);
  });

  it('covers every action the code defines', () => {
    expect(TABLE.map(([action]) => action).sort()).toEqual([...ACTIONS].sort());
  });
});

describe('can()', () => {
  it('refuses nobody', () => {
    expect(can(null, 'tests.take')).toBe(false);
    expect(can(undefined, 'students.manage')).toBe(false);
  });

  it('refuses a blocked account every capability it would otherwise hold', () => {
    const blocked: Actor = {...faculty, status: 'BLOCKED'};
    for (const action of actionsFor(Role.FACULTY)) {
      expect(can(blocked, action)).toBe(false);
    }
  });

  it('keeps a student inside their own analytics', () => {
    expect(can(student, 'analytics.viewOwn', {ownerId: student.id})).toBe(true);
    expect(can(student, 'analytics.viewOwn', {ownerId: 'someone-else'})).toBe(false);
  });

  it('does not let a student read the whole batch', () => {
    expect(can(student, 'analytics.viewAll')).toBe(false);
  });

  it('does not let faculty touch the syllabus, blueprints or other faculty', () => {
    expect(can(faculty, 'syllabus.manage')).toBe(false);
    expect(can(faculty, 'faculty.manage')).toBe(false);
    expect(can(faculty, 'settings.manage')).toBe(false);
    expect(can(faculty, 'audit.viewAll')).toBe(false);
  });

  it('does not let the super admin take a paper', () => {
    expect(can(sa, 'tests.take')).toBe(false);
  });
});

describe('areas', () => {
  it('lets each role into its own', () => {
    expect(mayEnter(Role.STUDENT, 'student')).toBe(true);
    expect(mayEnter(Role.FACULTY, 'faculty')).toBe(true);
    expect(mayEnter(Role.SUPER_ADMIN, 'superAdmin')).toBe(true);
  });

  it('keeps a student out of the faculty and admin areas', () => {
    expect(mayEnter(Role.STUDENT, 'faculty')).toBe(false);
    expect(mayEnter(Role.STUDENT, 'superAdmin')).toBe(false);
  });

  it('keeps faculty out of the admin area', () => {
    expect(mayEnter(Role.FACULTY, 'superAdmin')).toBe(false);
  });

  it('lets the super admin into the faculty area, since they hold its powers', () => {
    expect(mayEnter(Role.SUPER_ADMIN, 'faculty')).toBe(true);
  });

  it('keeps faculty and the super admin out of the student area', () => {
    // There is no "view as a student" here: §6 gives the super admin
    // impersonation, which is audited, rather than a quiet back door.
    expect(mayEnter(Role.FACULTY, 'student')).toBe(false);
    expect(mayEnter(Role.SUPER_ADMIN, 'student')).toBe(false);
  });
});

describe('homePathFor', () => {
  it('sends each role to its own home', () => {
    expect(homePathFor(Role.STUDENT)).toBe('/s');
    expect(homePathFor(Role.FACULTY)).toBe('/f');
    expect(homePathFor(Role.SUPER_ADMIN)).toBe('/sa');
  });
});
