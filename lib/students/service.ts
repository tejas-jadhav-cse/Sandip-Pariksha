import {Prisma, Role, UserStatus} from '@prisma/client';
import {AUDIT, type AuditEntry, audit, auditMany} from '../audit';
import {generatePassword, hashPassword} from '../auth/password';
import {destroyAllSessions} from '../auth/session';
import {
  type ImportContext,
  type StudentImportPreview,
  buildStudentImportPreview,
} from '../importers/students';
import {readTable} from '../importers/table';
import type {CredentialListStudent} from '../pdf/slips';
import {prisma} from '../prisma';
import {getObject, putObject} from '../s3';

/**
 * Everything the faculty students screen actually does (spec §12.3, §13.5–6).
 *
 * Kept apart from the server actions so each piece is callable from a route
 * handler, the worker or a test without going through a form, and so the
 * permission check in the action is the only place that has to remember it.
 *
 * Every write in here audits. A student's class, their password, whether they
 * are blocked — those are the things a parent might one day ask about.
 */

/**
 * A refusal a teacher can act on. `code` is a message key under
 * `students.error`, so the screen says it in the teacher's language; the
 * English message is for logs.
 */
export class StudentError extends Error {
  constructor(
    readonly code: 'importGone' | 'streamMissing' | 'yearMissing' | 'batchMissing' | 'prnTaken',
    message: string,
    readonly values: Record<string, string> = {},
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Listing
// ---------------------------------------------------------------------------

export interface StudentFilters {
  search?: string;
  standard?: number;
  streamCode?: string;
  division?: string;
  batchId?: string;
  status?: 'ACTIVE' | 'BLOCKED' | 'LOCKED' | 'NEVER_SIGNED_IN';
}

export interface StudentRow {
  userId: string;
  prn: string;
  fullName: string;
  className: string;
  streamCode: string;
  standard: number;
  division: string;
  batchNames: string[];
  batchIds: string[];
  lastLoginAt: Date | null;
  status: UserStatus;
  isLocked: boolean;
  mustChangePassword: boolean;
}

/** "12 Sci A" — the short form a student recognises. */
export function classNameOf(standardNumber: number, streamCode: string, division: string): string {
  const stream = streamCode === 'SCI' ? 'Sci' : streamCode === 'COM' ? 'Com' : 'Common';
  return `${standardNumber} ${stream} ${division}`.trim();
}

export async function listStudents(filters: StudentFilters = {}): Promise<StudentRow[]> {
  // Built as named pieces rather than by mutating one object: the stream and
  // user conditions each take two filters, and spreading a half-built relation
  // filter is how you end up searching for the wrong class.
  const user: Prisma.UserWhereInput = {deletedAt: null};
  if (filters.status === 'BLOCKED') user.status = UserStatus.BLOCKED;
  if (filters.status === 'ACTIVE') user.status = UserStatus.ACTIVE;
  if (filters.status === 'LOCKED') user.lockedUntil = {gt: new Date()};
  if (filters.status === 'NEVER_SIGNED_IN') user.lastLoginAt = null;

  const stream: Prisma.StreamWhereInput = {};
  if (filters.streamCode) stream.code = filters.streamCode;
  if (filters.standard) stream.standard = {number: filters.standard};

  const where: Prisma.StudentProfileWhereInput = {user};
  if (Object.keys(stream).length > 0) where.stream = stream;

  if (filters.search?.trim()) {
    const term = filters.search.trim();
    where.OR = [
      {prn: {contains: term, mode: 'insensitive'}},
      {fullName: {contains: term, mode: 'insensitive'}},
    ];
  }
  if (filters.division) where.division = filters.division;
  if (filters.batchId) where.batches = {some: {batchId: filters.batchId}};

  const profiles = await prisma.studentProfile.findMany({
    where,
    include: {
      user: true,
      stream: {include: {standard: true}},
      batches: {include: {batch: true}},
    },
    orderBy: [{stream: {code: 'asc'}}, {division: 'asc'}, {rollNo: 'asc'}, {fullName: 'asc'}],
  });

  const now = Date.now();
  return profiles.map((profile) => ({
    userId: profile.userId,
    prn: profile.prn,
    fullName: profile.fullName,
    className: classNameOf(profile.stream.standard.number, profile.stream.code, profile.division),
    streamCode: profile.stream.code,
    standard: profile.stream.standard.number,
    division: profile.division,
    batchNames: profile.batches.map((link) => link.batch.name),
    batchIds: profile.batches.map((link) => link.batchId),
    lastLoginAt: profile.user.lastLoginAt,
    status: profile.user.status,
    isLocked: (profile.user.lockedUntil?.getTime() ?? 0) > now,
    mustChangePassword: profile.user.mustChangePassword,
  }));
}

export interface StudentFilterOptions {
  standards: number[];
  streams: {code: string; name: string}[];
  divisions: string[];
  batches: {id: string; name: string}[];
  academicYears: {id: string; label: string}[];
}

export async function studentFilterOptions(): Promise<StudentFilterOptions> {
  const [streams, divisions, batches, years] = await Promise.all([
    prisma.stream.findMany({include: {standard: true}, orderBy: {code: 'asc'}}),
    prisma.studentProfile.findMany({distinct: ['division'], select: {division: true}}),
    prisma.batch.findMany({orderBy: {name: 'asc'}, select: {id: true, name: true}}),
    prisma.academicYear.findMany({orderBy: {label: 'desc'}, select: {id: true, label: true}}),
  ]);

  return {
    standards: [...new Set(streams.map((stream) => stream.standard.number))].sort(),
    streams: streams.map((stream) => ({code: stream.code, name: stream.name})),
    divisions: [...new Set(divisions.map((row) => row.division))].sort(),
    batches,
    academicYears: years,
  };
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

export const IMPORT_KIND = 'students';

/**
 * The sheet the generated template puts the rows on.
 *
 * Named rather than taken as "the first sheet", because the template opens
 * with a "Read me" page — a teacher who fills in the file we gave them was
 * otherwise told it had no PRN column.
 */
const SHEET_NAME = 'Students';

export async function importContext(): Promise<ImportContext> {
  const [years, streams, prns, batches] = await Promise.all([
    prisma.academicYear.findMany({select: {label: true}}),
    prisma.stream.findMany({select: {code: true}}),
    prisma.studentProfile.findMany({select: {prn: true}}),
    prisma.batch.findMany({select: {name: true}}),
  ]);

  return {
    academicYears: years.map((year) => year.label),
    streamCodes: streams.map((stream) => stream.code),
    existingPrns: new Set(prns.map((row) => row.prn)),
    batchNames: batches.map((batch) => batch.name),
  };
}

/** The counts and error rows the stepper shows, with the file kept for step 3. */
export interface ImportJobView {
  id: string;
  fileName: string;
  preview: StudentImportPreview;
}

export async function createImportJob(
  actorId: string,
  fileName: string,
  data: Uint8Array,
): Promise<ImportJobView> {
  const table = await readTable(data, fileName, {sheet: SHEET_NAME});
  const preview = buildStudentImportPreview(table, await importContext());

  const extension = fileName.toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx';
  const job = await prisma.importJob.create({
    data: {
      kind: IMPORT_KIND,
      fileKey: 'pending',
      status: 'PREVIEW',
      createdById: actorId,
      summary: asJson(summaryOf(fileName, preview)),
      errors: preview.errors as unknown as Prisma.InputJsonValue,
    },
  });

  // Keyed by job id so a re-upload of the same file never collides, and so a
  // stale object can be traced back to the job that made it.
  const fileKey = `imports/students/${job.id}.${extension}`;
  await putObject(fileKey, data, contentTypeFor(extension));
  await prisma.importJob.update({where: {id: job.id}, data: {fileKey}});

  await audit({
    actorId,
    action: AUDIT.studentsImportPreviewed,
    entity: 'ImportJob',
    entityId: job.id,
    after: {fileName, totalRows: preview.totalRows, errors: preview.errors.length},
  });

  return {id: job.id, fileName, preview};
}

export async function readImportJob(id: string): Promise<ImportJobView | null> {
  const job = await prisma.importJob.findUnique({where: {id}});
  if (!job || job.kind !== IMPORT_KIND) return null;

  const summary = (job.summary ?? {}) as {fileName?: string};
  const fileName = summary.fileName ?? 'student list';

  // Re-read and re-check rather than trusting the stored summary: the file is
  // the record, and the database may have moved on since the preview.
  const data = await getObject(job.fileKey);
  const table = await readTable(data, fileName, {sheet: SHEET_NAME});
  const preview = buildStudentImportPreview(table, await importContext());

  return {id: job.id, fileName, preview};
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  /** Fresh passwords for the students just created, for the slips. */
  issued: CredentialListStudent[];
}

/**
 * Creates the students the preview said were ready.
 *
 * The file is re-read and re-validated here; the browser only says which job
 * and whether to update rows whose PRN is already in the system. Trusting a
 * posted preview would let anyone with the form create students of their
 * choosing.
 */
export async function commitImportJob(
  actorId: string,
  id: string,
  options: {updateExisting: boolean},
): Promise<ImportResult> {
  const job = await readImportJob(id);
  if (!job) throw new StudentError('importGone', 'That import is no longer available');

  const {preview} = job;
  const [years, streams] = await Promise.all([
    prisma.academicYear.findMany({select: {id: true, label: true}}),
    prisma.stream.findMany({select: {id: true, code: true}}),
  ]);
  const yearIdByLabel = new Map(years.map((year) => [year.label, year.id]));
  const streamIdByCode = new Map(streams.map((stream) => [stream.code, stream.id]));

  const issued: CredentialListStudent[] = [];
  const trail: AuditEntry[] = [];
  let created = 0;

  for (const row of preview.ready) {
    const password = row.password ?? generatePassword();
    const streamId = streamIdByCode.get(row.streamCode);
    const academicYearId = yearIdByLabel.get(row.academicYear);
    if (!streamId || !academicYearId) continue;

    const user = await prisma.user.create({
      data: {
        role: Role.STUDENT,
        loginId: row.prn,
        passwordHash: await hashPassword(password),
        student: {
          create: {
            prn: row.prn,
            fullName: row.fullName,
            streamId,
            division: row.division,
            rollNo: row.rollNo,
            academicYearId,
            gender: row.gender,
            dob: row.dob,
            mobile: row.mobile,
            email: row.email,
            parentName: row.parentName,
            parentMobile: row.parentMobile,
            extra: Object.keys(row.extra).length > 0 ? row.extra : Prisma.JsonNull,
          },
        },
      },
    });

    created += 1;
    issued.push({
      prn: row.prn,
      fullName: row.fullName,
      className: classNameOf(row.standard, row.streamCode, row.division),
      division: row.division,
      password,
    });
    trail.push({
      actorId,
      action: AUDIT.studentCreated,
      entity: 'User',
      entityId: user.id,
      after: {prn: row.prn, streamCode: row.streamCode, division: row.division, importJobId: id},
    });

    if (row.batch) {
      await addToBatch(user.id, row.batch, row.streamCode, row.academicYear);
    }
  }

  let updated = 0;
  if (options.updateExisting) {
    for (const row of preview.existing) {
      const streamId = streamIdByCode.get(row.streamCode);
      const academicYearId = yearIdByLabel.get(row.academicYear);
      if (!streamId || !academicYearId) continue;

      // Deliberately never touches the password or the account's status.
      const profile = await prisma.studentProfile.update({
        where: {prn: row.prn},
        data: {
          fullName: row.fullName,
          streamId,
          division: row.division,
          rollNo: row.rollNo,
          academicYearId,
          gender: row.gender,
          dob: row.dob,
          mobile: row.mobile,
          email: row.email,
          parentName: row.parentName,
          parentMobile: row.parentMobile,
        },
      });
      updated += 1;
      trail.push({
        actorId,
        action: AUDIT.studentUpdated,
        entity: 'StudentProfile',
        entityId: profile.userId,
        after: {prn: row.prn, streamCode: row.streamCode, division: row.division, importJobId: id},
      });
      if (row.batch) {
        await addToBatch(profile.userId, row.batch, row.streamCode, row.academicYear);
      }
    }
  }

  await auditMany(trail);

  await prisma.importJob.update({
    where: {id},
    data: {
      status: 'DONE',
      summary: asJson({
        ...summaryOf(job.fileName, preview),
        created,
        updated,
        skipped: preview.errors.length + (options.updateExisting ? 0 : preview.existing.length),
      }),
    },
  });

  await audit({
    actorId,
    action: AUDIT.studentsImported,
    entity: 'ImportJob',
    entityId: id,
    after: {created, updated, skipped: preview.errors.length},
  });

  return {
    created,
    updated,
    skipped: preview.errors.length + (options.updateExisting ? 0 : preview.existing.length),
    issued,
  };
}

/**
 * Puts a student in a batch, creating the batch if the file named a new one.
 *
 * `studentId` is the **user id**, not the PRN: `BatchStudent.studentId` points
 * at `StudentProfile.userId`. The two are easy to confuse because a student's
 * login id is their PRN, and getting it wrong fails only at insert time.
 */
async function addToBatch(
  studentUserId: string,
  batchName: string,
  streamCode: string,
  academicYear: string,
): Promise<void> {
  const [stream, year] = await Promise.all([
    prisma.stream.findUnique({where: {code: streamCode}}),
    prisma.academicYear.findUnique({where: {label: academicYear}}),
  ]);
  if (!stream || !year) return;

  const batch = await prisma.batch.upsert({
    where: {academicYearId_name: {academicYearId: year.id, name: batchName}},
    update: {},
    create: {name: batchName, academicYearId: year.id, streamId: stream.id},
  });

  await prisma.batchStudent.upsert({
    where: {batchId_studentId: {batchId: batch.id, studentId: studentUserId}},
    update: {},
    create: {batchId: batch.id, studentId: studentUserId},
  });
}

interface ImportSummary {
  fileName: string;
  totalRows: number;
  ready: number;
  existing: number;
  errors: number;
  unknownColumns: string[];
  missingColumns: string[];
  newBatches: string[];
}

/**
 * Prisma's Json input type wants an index signature, which an interface with
 * named fields can never have. The shape is plain data either way.
 */
function asJson(value: object): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function summaryOf(fileName: string, preview: StudentImportPreview): ImportSummary {
  return {
    fileName,
    totalRows: preview.totalRows,
    ready: preview.ready.length,
    existing: preview.existing.length,
    errors: preview.errors.length,
    unknownColumns: preview.unknownColumns,
    missingColumns: preview.missingColumns,
    newBatches: preview.newBatches,
  };
}

function contentTypeFor(extension: string): string {
  return extension === 'csv'
    ? 'text/csv'
    : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
}

// ---------------------------------------------------------------------------
// Passwords, blocking, unlocking
// ---------------------------------------------------------------------------

/**
 * Issues a new password for each student and returns them in the clear, once.
 *
 * Every other session that student had is ended: a reset is what a teacher
 * does when a slip has been seen by the wrong person.
 */
export async function resetPasswords(
  actorId: string,
  userIds: readonly string[],
): Promise<CredentialListStudent[]> {
  const profiles = await prisma.studentProfile.findMany({
    where: {userId: {in: [...userIds]}, user: {deletedAt: null}},
    include: {stream: {include: {standard: true}}},
  });

  const issued: CredentialListStudent[] = [];
  for (const profile of profiles) {
    const password = generatePassword();
    await prisma.user.update({
      where: {id: profile.userId},
      data: {
        passwordHash: await hashPassword(password),
        failedLogins: 0,
        lockedUntil: null,
      },
    });
    await destroyAllSessions(profile.userId);

    issued.push({
      prn: profile.prn,
      fullName: profile.fullName,
      className: classNameOf(profile.stream.standard.number, profile.stream.code, profile.division),
      division: profile.division,
      password,
    });

    await audit({
      actorId,
      action: AUDIT.studentPasswordReset,
      entity: 'User',
      entityId: profile.userId,
      after: {prn: profile.prn},
    });
  }

  return issued;
}

export async function setBlocked(
  actorId: string,
  userIds: readonly string[],
  blocked: boolean,
): Promise<number> {
  const users = await prisma.user.findMany({
    where: {id: {in: [...userIds]}, role: Role.STUDENT, deletedAt: null},
    select: {id: true, loginId: true, status: true},
  });

  for (const user of users) {
    await prisma.user.update({
      where: {id: user.id},
      data: {status: blocked ? UserStatus.BLOCKED : UserStatus.ACTIVE},
    });
    // A blocked account must not keep writing a paper it already opened.
    if (blocked) await destroyAllSessions(user.id);

    await audit({
      actorId,
      action: blocked ? AUDIT.studentBlocked : AUDIT.studentUnblocked,
      entity: 'User',
      entityId: user.id,
      before: {status: user.status},
      after: {status: blocked ? UserStatus.BLOCKED : UserStatus.ACTIVE, prn: user.loginId},
    });
  }

  return users.length;
}

/**
 * Clears a lock from wrong passwords, without changing the password.
 *
 * Five wrong attempts lock an account for fifteen minutes (spec §16). A
 * student who mistyped their slip in front of a class should not have to wait
 * that out, and should not need a new password either — a reset would mean
 * reprinting a slip for one person. This is the small door between the two.
 */
export async function unlockAccounts(actorId: string, userIds: readonly string[]): Promise<number> {
  const users = await prisma.user.findMany({
    where: {id: {in: [...userIds]}, role: Role.STUDENT, deletedAt: null},
    select: {id: true, loginId: true, failedLogins: true, lockedUntil: true},
  });

  for (const user of users) {
    await prisma.user.update({
      where: {id: user.id},
      data: {failedLogins: 0, lockedUntil: null},
    });
    await audit({
      actorId,
      action: AUDIT.studentUnlocked,
      entity: 'User',
      entityId: user.id,
      before: {failedLogins: user.failedLogins, lockedUntil: user.lockedUntil?.toISOString()},
      after: {prn: user.loginId},
    });
  }

  return users.length;
}

// ---------------------------------------------------------------------------
// Class, stream and batch
// ---------------------------------------------------------------------------

/**
 * Sets a student's stream and division (spec §1: a student never may).
 *
 * The standard follows from the stream — SCI and COM belong to Std 12,
 * XI_COMMON to Std 11 — so there is nothing to pick twice and nothing to get
 * out of step.
 */
export async function setClassAndStream(
  actorId: string,
  userIds: readonly string[],
  change: {streamCode?: string; division?: string; academicYearId?: string},
): Promise<number> {
  const stream = change.streamCode
    ? await prisma.stream.findUnique({where: {code: change.streamCode}})
    : null;
  if (change.streamCode && !stream) {
    throw new StudentError('streamMissing', 'That stream does not exist');
  }

  const profiles = await prisma.studentProfile.findMany({
    where: {userId: {in: [...userIds]}, user: {deletedAt: null}},
    include: {stream: true},
  });

  for (const profile of profiles) {
    const before = {streamCode: profile.stream.code, division: profile.division};
    await prisma.studentProfile.update({
      where: {userId: profile.userId},
      data: {
        streamId: stream?.id ?? profile.streamId,
        division: change.division ?? profile.division,
        academicYearId: change.academicYearId ?? profile.academicYearId,
      },
    });

    await audit({
      actorId,
      action: AUDIT.studentClassChanged,
      entity: 'StudentProfile',
      entityId: profile.userId,
      before,
      after: {
        prn: profile.prn,
        streamCode: stream?.code ?? profile.stream.code,
        division: change.division ?? profile.division,
      },
    });
  }

  return profiles.length;
}

export async function moveToBatch(
  actorId: string,
  userIds: readonly string[],
  batchId: string,
): Promise<number> {
  const batch = await prisma.batch.findUnique({where: {id: batchId}});
  if (!batch) throw new StudentError('batchMissing', 'That batch does not exist');

  const profiles = await prisma.studentProfile.findMany({
    where: {userId: {in: [...userIds]}, user: {deletedAt: null}},
    select: {userId: true, prn: true},
  });

  for (const profile of profiles) {
    await prisma.batchStudent.upsert({
      where: {batchId_studentId: {batchId, studentId: profile.userId}},
      update: {},
      create: {batchId, studentId: profile.userId},
    });
    await audit({
      actorId,
      action: AUDIT.studentBatchChanged,
      entity: 'StudentProfile',
      entityId: profile.userId,
      after: {prn: profile.prn, batch: batch.name},
    });
  }

  return profiles.length;
}

// ---------------------------------------------------------------------------
// One student at a time
// ---------------------------------------------------------------------------

export interface NewStudent {
  prn: string;
  fullName: string;
  streamCode: string;
  division: string;
  rollNo?: string | null;
  academicYearLabel: string;
  mobile?: string | null;
  email?: string | null;
  parentName?: string | null;
  parentMobile?: string | null;
  password?: string | null;
}

export async function addStudent(
  actorId: string,
  input: NewStudent,
): Promise<CredentialListStudent> {
  const [stream, year, clash] = await Promise.all([
    prisma.stream.findUnique({where: {code: input.streamCode}, include: {standard: true}}),
    prisma.academicYear.findUnique({where: {label: input.academicYearLabel}}),
    prisma.user.findUnique({where: {loginId: input.prn}}),
  ]);

  if (!stream) throw new StudentError('streamMissing', 'That stream does not exist');
  if (!year) throw new StudentError('yearMissing', 'That academic year does not exist');
  if (clash) {
    throw new StudentError('prnTaken', `PRN ${input.prn} is already in the system`, {
      prn: input.prn,
    });
  }

  const password = input.password || generatePassword();
  const user = await prisma.user.create({
    data: {
      role: Role.STUDENT,
      loginId: input.prn,
      passwordHash: await hashPassword(password),
      student: {
        create: {
          prn: input.prn,
          fullName: input.fullName,
          streamId: stream.id,
          division: input.division,
          rollNo: input.rollNo ?? null,
          academicYearId: year.id,
          mobile: input.mobile ?? null,
          email: input.email ?? null,
          parentName: input.parentName ?? null,
          parentMobile: input.parentMobile ?? null,
        },
      },
    },
  });

  await audit({
    actorId,
    action: AUDIT.studentCreated,
    entity: 'User',
    entityId: user.id,
    after: {prn: input.prn, streamCode: stream.code, division: input.division},
  });

  return {
    prn: input.prn,
    fullName: input.fullName,
    className: classNameOf(stream.standard.number, stream.code, input.division),
    division: input.division,
    password,
  };
}
