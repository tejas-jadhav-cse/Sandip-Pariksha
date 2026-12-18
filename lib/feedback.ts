import {Role, UserStatus} from '@prisma/client';
import {z} from 'zod';
import {prisma} from './prisma';
import {SETTING_DEFAULTS} from './settings';
import type {CurrentUser} from './auth/current-user';

/**
 * Pilot feedback (Phase 2 §G7, DECISIONS.md D-140).
 *
 * While the `pilotFeedback` setting is on, students in a pilot batch — and
 * faculty, unless `pilotFeedback.faculty` is off — get a small Feedback
 * button: a 1–5 rating, "What was confusing?" and "What should we improve?".
 * The super admin reads them at /sa/feedback and downloads them as CSV.
 * Turning the setting off hides the button; the answers stay until deleted.
 */

export type FeedbackAudience = 'student' | 'faculty';

export const feedbackInput = z.object({
  rating: z.number().int().min(1).max(5),
  confusing: z.string().trim().max(2000),
  improve: z.string().trim().max(2000),
  page: z.string().trim().max(200).optional(),
});
export type FeedbackInput = z.infer<typeof feedbackInput>;

/**
 * The two switches, read from the database every time rather than through
 * `getSetting`'s one-minute cache: that cache lives per module instance, so
 * the super admin's own page and the button's endpoint could each keep the
 * old value for a minute after the switch moved. Two rows by primary key.
 */
export async function pilotSwitches(): Promise<{enabled: boolean; faculty: boolean}> {
  const rows = await prisma.setting.findMany({
    where: {key: {in: ['pilotFeedback', 'pilotFeedback.faculty']}},
  });
  const value = (key: 'pilotFeedback' | 'pilotFeedback.faculty') => {
    const stored = rows.find((row) => row.key === key)?.value;
    return typeof stored === 'boolean' ? stored : SETTING_DEFAULTS[key];
  };
  return {enabled: value('pilotFeedback'), faculty: value('pilotFeedback.faculty')};
}

/** Who sees the button, and with which wording; null for nobody. */
export async function feedbackAudience(user: CurrentUser | null): Promise<FeedbackAudience | null> {
  if (!user || user.status !== 'ACTIVE') return null;
  const switches = await pilotSwitches();
  if (!switches.enabled) return null;

  if (user.role === Role.FACULTY) return switches.faculty ? 'faculty' : null;
  if (user.role !== Role.STUDENT) return null;

  const inPilot = await prisma.batchStudent.count({
    where: {studentId: user.id, batch: {pilotFeedback: true}},
  });
  return inPilot > 0 ? 'student' : null;
}

/** A page path worth keeping: a path, never a query string or a host. */
export function cleanPage(page: string | undefined): string | null {
  if (!page) return null;
  const path = page.split(/[?#]/)[0] ?? '';
  return /^\/[\w\-/[\]().]*$/.test(path) ? path.slice(0, 200) : null;
}

export async function saveFeedback(user: CurrentUser, input: FeedbackInput): Promise<void> {
  await prisma.feedback.create({
    data: {
      userId: user.id,
      role: user.role,
      rating: input.rating,
      confusing: input.confusing || null,
      improve: input.improve || null,
      page: cleanPage(input.page),
    },
  });
}

export interface FeedbackRow {
  id: string;
  at: Date;
  role: Role;
  /** Name and PRN or faculty ID, or "(deleted account)". */
  who: string;
  loginId: string | null;
  batches: string;
  rating: number;
  confusing: string | null;
  improve: string | null;
  page: string | null;
}

export async function listFeedback(): Promise<FeedbackRow[]> {
  const rows = await prisma.feedback.findMany({orderBy: {createdAt: 'desc'}});
  const users = await prisma.user.findMany({
    where: {id: {in: [...new Set(rows.map((row) => row.userId))]}},
    select: {
      id: true,
      loginId: true,
      student: {
        select: {
          fullName: true,
          batches: {select: {batch: {select: {name: true}}}},
        },
      },
      faculty: {select: {name: true}},
    },
  });
  const byId = new Map(users.map((user) => [user.id, user]));

  return rows.map((row) => {
    const user = byId.get(row.userId);
    return {
      id: row.id,
      at: row.createdAt,
      role: row.role,
      who: user?.student?.fullName ?? user?.faculty?.name ?? user?.loginId ?? '',
      loginId: user?.loginId ?? null,
      batches: user?.student?.batches.map((entry) => entry.batch.name).join(', ') ?? '',
      rating: row.rating,
      confusing: row.confusing,
      improve: row.improve,
      page: row.page,
    };
  });
}

/** RFC 4180 quoting, and a leading ' on anything a spreadsheet would run as a formula. */
export function csvCell(value: string | number | null): string {
  if (value === null) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function feedbackCsv(rows: readonly FeedbackRow[]): string {
  const header = ['Sent at', 'Role', 'Name', 'Login ID', 'Batches', 'Rating', 'What was confusing', 'What to improve', 'Page'];
  const lines = rows.map((row) =>
    [
      row.at.toISOString(),
      row.role === Role.FACULTY ? 'Faculty' : 'Student',
      row.who,
      row.loginId,
      row.batches,
      row.rating,
      row.confusing,
      row.improve,
      row.page,
    ]
      .map(csvCell)
      .join(','),
  );
  // The BOM makes Excel read the file as UTF-8 (Marathi answers stay Marathi).
  return `\uFEFF${[header.map(csvCell).join(','), ...lines].join('\r\n')}\r\n`;
}

export interface PilotBatch {
  id: string;
  name: string;
  course: string;
  year: string;
  students: number;
  pilot: boolean;
}

export async function pilotBatches(): Promise<PilotBatch[]> {
  const batches = await prisma.batch.findMany({
    orderBy: [{academicYear: {label: 'desc'}}, {name: 'asc'}],
    select: {
      id: true,
      name: true,
      pilotFeedback: true,
      academicYear: {select: {label: true}},
      stream: {select: {name: true, standard: {select: {number: true, name: true}}}},
      _count: {select: {students: true}},
    },
  });
  return batches
    .filter((batch) => batch.name !== 'Load test batch')
    .map((batch) => ({
      id: batch.id,
      name: batch.name,
      course: `${batch.stream.standard.name || `${batch.stream.standard.number}th`} ${batch.stream.name}`,
      year: batch.academicYear.label,
      students: batch._count.students,
      pilot: batch.pilotFeedback,
    }));
}

/** How many active accounts would see the button right now. */
export async function pilotReach(): Promise<{students: number; faculty: number}> {
  const [students, faculty] = await Promise.all([
    prisma.user.count({
      where: {
        role: Role.STUDENT,
        status: UserStatus.ACTIVE,
        deletedAt: null,
        student: {batches: {some: {batch: {pilotFeedback: true}}}},
      },
    }),
    prisma.user.count({where: {role: Role.FACULTY, status: UserStatus.ACTIVE, deletedAt: null}}),
  ]);
  return {students, faculty};
}
