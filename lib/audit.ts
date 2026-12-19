import type {Prisma} from '@prisma/client';
import {prisma} from './prisma';
import {logger} from './logger';

/**
 * Audit trail (spec §7, §16).
 *
 * Every create, update and delete of a User, StudentProfile, Batch,
 * Question, Paper, Blueprint, LiveExam, answer check or Setting
 * goes through here, as does every sign-in, sign-out, lockout and password
 * change. Entries are kept for at least two academic years.
 *
 * Writing the log must never break the action it records: a failure here is
 * logged to stderr and swallowed. That is a deliberate trade — losing one
 * audit row is better than failing a student's sign-in during an exam — and
 * the stderr line is what makes the loss visible.
 */
export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: Prisma.InputJsonValue | null;
  after?: Prisma.InputJsonValue | null;
  ip?: string | null;
}

/** Field names whose values must never reach the audit log. */
const REDACTED = new Set([
  'password',
  'passwordHash',
  'newPassword',
  'currentPassword',
  'totpSecret',
  'token',
  'sessionId',
]);

/**
 * Strips secrets from a before/after snapshot. Hashes are as sensitive as the
 * password itself here: the log is readable by every super admin.
 */
export function redact<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => redact(item)) as unknown as T;
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      out[key] = REDACTED.has(key) ? '[redacted]' : redact(inner);
    }
    return out as unknown as T;
  }
  return value;
}

export async function audit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        before: entry.before == null ? undefined : redact(entry.before),
        after: entry.after == null ? undefined : redact(entry.after),
        ip: entry.ip ?? null,
      },
    });
  } catch (error) {
    logger.error('audit.write_failed', {
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Writes many entries at once.
 *
 * An import creates a whole class in one go; one round trip per row would add
 * a few hundred inserts to an action a teacher is waiting on. Same failure
 * policy as `audit`.
 */
export async function auditMany(entries: readonly AuditEntry[]): Promise<void> {
  if (entries.length === 0) return;
  try {
    await prisma.auditLog.createMany({
      data: entries.map((entry) => ({
        actorId: entry.actorId ?? null,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId ?? null,
        before: entry.before == null ? undefined : redact(entry.before),
        after: entry.after == null ? undefined : redact(entry.after),
        ip: entry.ip ?? null,
      })),
    });
  } catch (error) {
    logger.error('audit.write_failed', {
      action: entries[0]?.action,
      entity: entries[0]?.entity,
      count: entries.length,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Action names, so a typo cannot silently create a new one. */
export const AUDIT = {
  // M2 — auth
  loginSuccess: 'auth.login.success',
  loginFailed: 'auth.login.failed',
  loginBlocked: 'auth.login.blocked',
  loginLocked: 'auth.login.locked',
  logout: 'auth.logout',
  passwordChanged: 'auth.password.changed',
  totpEnrolled: 'auth.totp.enrolled',
  totpFailed: 'auth.totp.failed',
  languageChanged: 'user.language.changed',

  // View as (spec §6, §12.4). The actor is always the super admin; the entity
  // is the person being looked at.
  viewAsStart: 'viewAs.start',
  viewAsEnd: 'viewAs.end',
  /** One per page opened while viewing as someone, with its path. */
  viewAsPage: 'viewAs.page',
  /** A write the read-only rule refused, with its method and path. */
  viewAsBlockedWrite: 'viewAs.blockedWrite',

  // M3 — students, batches, slips
  studentsImportPreviewed: 'students.import.previewed',
  studentsImported: 'students.import.committed',
  /** The ERP import check: a dry run that creates nothing (Phase 2 G6). */
  studentsImportChecked: 'students.import.checked',
  /** The super admin recorded a load test result on Launch readiness (G6). */
  loadTestRecorded: 'launch.load_test.recorded',
  studentCreated: 'student.created',
  studentUpdated: 'student.updated',
  studentPasswordReset: 'student.password.reset',
  studentBlocked: 'student.blocked',
  studentUnblocked: 'student.unblocked',
  /** Cleared a lockout from wrong passwords — not the same as unblocking. */
  studentUnlocked: 'student.unlocked',
  studentClassChanged: 'student.class.changed',
  studentBatchChanged: 'student.batch.changed',
  slipsPrinted: 'student.slips.printed',
  /** Data left the system as a file (spec §16 "exports audited", Phase 2 G4). */
  dataExported: 'data.exported',
  batchCreated: 'batch.created',
  batchRenamed: 'batch.renamed',
  batchDeleted: 'batch.deleted',
  facultyCreated: 'faculty.created',
  facultyUpdated: 'faculty.updated',
  facultyPasswordReset: 'faculty.password.reset',

  // M4 — syllabus (the content-slot uploads went in D-123; old rows keep
  // their action strings, which is all an audit entry needs)
  syllabusPreviewed: 'syllabus.import.previewed',
  syllabusImported: 'syllabus.import.committed',
  syllabusActivated: 'syllabus.version.activated',
  standardVisibilityChanged: 'standard.visibility.changed',
  blueprintSaved: 'blueprint.saved',

  // M10A — roadmaps
  roadmapUploaded: 'roadmap.uploaded',
  roadmapRendered: 'roadmap.rendered',
  roadmapFailed: 'roadmap.failed',
  roadmapSeededSyllabus: 'roadmap.syllabus_seeded',
  roadmapRemoved: 'roadmap.removed',

  // M10A — School > Class > Course > Subject > Chapter
  structureClassAdded: 'structure.class_added',
  structureCourseAdded: 'structure.course_added',
  structureSubjectAdded: 'structure.subject_added',
  structureChapterAdded: 'structure.chapter_added',
  structureRenamed: 'structure.renamed',
  structureArchived: 'structure.archived',
  structureRestored: 'structure.restored',
  structureDeleted: 'structure.deleted',

  // M5 — question bank
  questionsPreviewed: 'questions.import.previewed',
  questionsImported: 'questions.import.committed',
  questionCreated: 'question.created',
  questionUpdated: 'question.updated',
  /** Published: from here a paper may draw it (spec §13.2). */
  questionApproved: 'question.approved',
  questionArchived: 'question.archived',
  questionDeleted: 'question.deleted',
  /** From the Question bank's tag picker; there is no syllabus screen (D-123). */
  conceptRenamed: 'concept.renamed',
  conceptMerged: 'concept.merged',

  // Faculty Papers: model papers and PYQs (D-126)
  paperPreviewed: 'paper.upload.previewed',
  paperUploaded: 'paper.uploaded',
  paperPublished: 'paper.published',
  paperUnpublished: 'paper.unpublished',
  paperUpdated: 'paper.updated',
  paperDeleted: 'paper.deleted',
  // The paper builder: a paper placed from the bank, cell by cell
  paperBuilt: 'paper.built',
  paperBuildSaved: 'paper.build.saved',
  paperDuplicated: 'paper.duplicated',
} as const;
