import type {Prisma} from '@prisma/client';
import {prisma} from './prisma';
import {logger} from './logger';

/**
 * Audit trail (spec §7, §16).
 *
 * Every create, update and delete of a User, StudentProfile, Batch,
 * ContentItem, Question, Paper, Blueprint, LiveExam, answer check or Setting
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

/** Action names used by M2, so a typo cannot silently create a new one. */
export const AUDIT = {
  loginSuccess: 'auth.login.success',
  loginFailed: 'auth.login.failed',
  loginBlocked: 'auth.login.blocked',
  loginLocked: 'auth.login.locked',
  logout: 'auth.logout',
  passwordChanged: 'auth.password.changed',
  totpEnrolled: 'auth.totp.enrolled',
  totpFailed: 'auth.totp.failed',
  languageChanged: 'user.language.changed',
} as const;
