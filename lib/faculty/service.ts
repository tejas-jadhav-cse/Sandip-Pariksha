import {Role, UserStatus} from '@prisma/client';
import {AUDIT, audit} from '../audit';
import {generatePassword, hashPassword} from '../auth/password';
import {destroyAllSessions} from '../auth/session';
import type {SlipStudent} from '../pdf/slips';
import {prisma} from '../prisma';

/**
 * Faculty accounts (spec §12.4) — super admin only.
 *
 * Faculty sign in with a faculty ID rather than an email, and get their
 * password on a printed slip exactly as students do: the same one-time
 * visibility rule, the same reset-to-reprint rule (spec §13.6).
 */

export interface FacultyRow {
  userId: string;
  facultyId: string;
  name: string;
  email: string | null;
  mobile: string | null;
  status: UserStatus;
  isLocked: boolean;
  lastLoginAt: Date | null;
  /** Empty means every batch (spec §1: off at launch). */
  batchScope: string[];
}

export async function listFaculty(): Promise<FacultyRow[]> {
  const profiles = await prisma.facultyProfile.findMany({
    where: {user: {deletedAt: null}},
    include: {user: true},
    orderBy: {name: 'asc'},
  });

  const now = Date.now();
  return profiles.map((profile) => ({
    userId: profile.userId,
    facultyId: profile.facultyId,
    name: profile.name,
    email: profile.email,
    mobile: profile.mobile,
    status: profile.user.status,
    isLocked: (profile.user.lockedUntil?.getTime() ?? 0) > now,
    lastLoginAt: profile.user.lastLoginAt,
    batchScope: profile.batchScope,
  }));
}

export interface NewFaculty {
  facultyId: string;
  name: string;
  email?: string | null;
  mobile?: string | null;
}

/** The login ID is taken. A type, so the screen can say so in the UI language. */
export class FacultyIdInUseError extends Error {
  constructor(readonly facultyId: string) {
    super(`${facultyId} is already in use`);
    this.name = 'FacultyIdInUseError';
  }
}

export async function createFaculty(actorId: string, input: NewFaculty): Promise<SlipStudent> {
  const clash = await prisma.user.findUnique({where: {loginId: input.facultyId}});
  if (clash) throw new FacultyIdInUseError(input.facultyId);

  const password = generatePassword();
  const user = await prisma.user.create({
    data: {
      role: Role.FACULTY,
      loginId: input.facultyId,
      passwordHash: await hashPassword(password),
      faculty: {
        create: {
          facultyId: input.facultyId,
          name: input.name,
          email: input.email ?? null,
          mobile: input.mobile ?? null,
        },
      },
    },
  });

  await audit({
    actorId,
    action: AUDIT.facultyCreated,
    entity: 'User',
    entityId: user.id,
    after: {facultyId: input.facultyId, name: input.name},
  });

  return {prn: input.facultyId, fullName: input.name, className: 'Faculty', password};
}

export async function updateFaculty(
  actorId: string,
  userId: string,
  input: {name?: string; email?: string | null; mobile?: string | null},
): Promise<void> {
  const before = await prisma.facultyProfile.findUnique({where: {userId}});
  if (!before) throw new Error('That faculty member does not exist');

  await prisma.facultyProfile.update({
    where: {userId},
    data: {
      name: input.name ?? before.name,
      email: input.email === undefined ? before.email : input.email,
      mobile: input.mobile === undefined ? before.mobile : input.mobile,
    },
  });

  await audit({
    actorId,
    action: AUDIT.facultyUpdated,
    entity: 'FacultyProfile',
    entityId: userId,
    before: {name: before.name, email: before.email, mobile: before.mobile},
    after: input,
  });
}

/** New password, every session ended, printable once (spec §13.6). */
export async function resetFacultyPasswords(
  actorId: string,
  userIds: readonly string[],
): Promise<SlipStudent[]> {
  const profiles = await prisma.facultyProfile.findMany({
    where: {userId: {in: [...userIds]}, user: {deletedAt: null}},
  });

  const issued: SlipStudent[] = [];
  for (const profile of profiles) {
    const password = generatePassword();
    await prisma.user.update({
      where: {id: profile.userId},
      data: {passwordHash: await hashPassword(password), failedLogins: 0, lockedUntil: null},
    });
    await destroyAllSessions(profile.userId);

    issued.push({
      prn: profile.facultyId,
      fullName: profile.name,
      className: 'Faculty',
      password,
    });

    await audit({
      actorId,
      action: AUDIT.facultyPasswordReset,
      entity: 'User',
      entityId: profile.userId,
      after: {facultyId: profile.facultyId},
    });
  }

  return issued;
}

export async function setFacultyBlocked(
  actorId: string,
  userId: string,
  blocked: boolean,
): Promise<void> {
  await prisma.user.update({
    where: {id: userId},
    data: {status: blocked ? UserStatus.BLOCKED : UserStatus.ACTIVE},
  });
  if (blocked) await destroyAllSessions(userId);

  await audit({
    actorId,
    action: blocked ? AUDIT.studentBlocked : AUDIT.studentUnblocked,
    entity: 'User',
    entityId: userId,
    after: {role: 'FACULTY', blocked},
  });
}

export async function unlockFaculty(actorId: string, userId: string): Promise<void> {
  await prisma.user.update({where: {id: userId}, data: {failedLogins: 0, lockedUntil: null}});
  await audit({
    actorId,
    action: AUDIT.studentUnlocked,
    entity: 'User',
    entityId: userId,
    after: {role: 'FACULTY'},
  });
}
