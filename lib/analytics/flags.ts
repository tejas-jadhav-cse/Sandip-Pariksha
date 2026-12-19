import {type IntegrityType, type Prisma} from '@prisma/client';
import {prisma} from '../prisma';
import {audit} from '../audit';
import type {CurrentUser} from '../auth/current-user';

/**
 * Integrity flags (spec §12.3 `/f/flags`, §11).
 *
 * Every event a browser reported, with a teacher's verdict on it. The point
 * of the screen is the verdict: a flag is a thing that happened, not a thing
 * a student did wrong, and an unreviewed list of three hundred of them helps
 * nobody. Marking one reviewed with a note is what turns it into a record.
 *
 * Nothing here cancels a paper. The only automatic consequence of flags is
 * the warning-limit auto-submit, which happened during the exam (spec §11).
 */

export interface FlagRow {
  id: string;
  at: Date;
  type: IntegrityType;
  durationMs: number | null;
  countsAsWarning: boolean;
  reviewed: boolean;
  note: string | null;
  attemptId: string;
  student: {userId: string; prn: string; fullName: string} | null;
  paperTitle: string;
  liveExamId: string | null;
  liveExamTitle: string | null;
}

export interface FlagFilters {
  reviewed?: 'yes' | 'no';
  type?: IntegrityType;
  liveExamId?: string;
  userId?: string;
  /** One student's one paper — the row a profile's test links to. */
  attemptId?: string;
}

export interface FlagPage {
  rows: FlagRow[];
  total: number;
  unreviewed: number;
  liveExams: {id: string; title: string}[];
}

const PAGE = 100;

export async function flagPage(filters: FlagFilters = {}): Promise<FlagPage> {
  // One attempt condition holding every attempt filter: spread one after
  // another, a second `attempt` key would silently replace the first.
  const attempt: Prisma.AttemptWhereInput = {
    ...(filters.liveExamId ? {liveExamId: filters.liveExamId} : {}),
    ...(filters.userId ? {userId: filters.userId} : {}),
    ...(filters.attemptId ? {id: filters.attemptId} : {}),
  };
  const where: Prisma.IntegrityEventWhereInput = {
    ...(filters.reviewed === 'yes' ? {reviewed: true} : {}),
    ...(filters.reviewed === 'no' ? {reviewed: false} : {}),
    ...(filters.type ? {type: filters.type} : {}),
    ...(Object.keys(attempt).length > 0 ? {attempt} : {}),
  };

  const [events, total, unreviewed, liveExams] = await Promise.all([
    prisma.integrityEvent.findMany({
      where,
      orderBy: {at: 'desc'},
      take: PAGE,
      select: {
        id: true,
        at: true,
        type: true,
        durationMs: true,
        countsAsWarning: true,
        reviewed: true,
        note: true,
        attemptId: true,
        attempt: {
          select: {
            userId: true,
            paper: {select: {title: true}},
            liveExamId: true,
          },
        },
      },
    }),
    prisma.integrityEvent.count({where}),
    prisma.integrityEvent.count({where: {reviewed: false, countsAsWarning: true}}),
    prisma.liveExam.findMany({
      orderBy: {scheduledAt: 'desc'},
      take: 20,
      select: {id: true, title: true},
    }),
  ]);

  const userIds = [...new Set(events.map((event) => event.attempt.userId))];
  const liveIds = [
    ...new Set(events.map((event) => event.attempt.liveExamId).filter((id): id is string => !!id)),
  ];

  const [students, exams] = await Promise.all([
    prisma.studentProfile.findMany({
      where: {userId: {in: userIds}},
      select: {userId: true, prn: true, fullName: true},
    }),
    prisma.liveExam.findMany({where: {id: {in: liveIds}}, select: {id: true, title: true}}),
  ]);

  const byUser = new Map(students.map((student) => [student.userId, student]));
  const byExam = new Map(exams.map((exam) => [exam.id, exam.title]));

  return {
    rows: events.map((event) => ({
      id: event.id,
      at: event.at,
      type: event.type,
      durationMs: event.durationMs,
      countsAsWarning: event.countsAsWarning,
      reviewed: event.reviewed,
      note: event.note,
      attemptId: event.attemptId,
      student: byUser.get(event.attempt.userId) ?? null,
      paperTitle: event.attempt.paper.title,
      liveExamId: event.attempt.liveExamId,
      liveExamTitle: event.attempt.liveExamId
        ? (byExam.get(event.attempt.liveExamId) ?? null)
        : null,
    })),
    total,
    unreviewed,
    liveExams,
  };
}

/** A teacher's verdict. Audited, because it is a judgement about a student. */
export async function reviewFlag(
  user: CurrentUser,
  id: string,
  note: string,
): Promise<{ok: boolean}> {
  const before = await prisma.integrityEvent.findUnique({
    where: {id},
    select: {reviewed: true, note: true},
  });
  if (!before) return {ok: false};

  await prisma.integrityEvent.update({
    where: {id},
    data: {reviewed: true, note: note.trim().slice(0, 500) || null},
  });

  await audit({
    actorId: user.id,
    action: 'integrity.review',
    entity: 'IntegrityEvent',
    entityId: id,
    before,
    after: {reviewed: true, note: note.trim().slice(0, 500) || null},
  });

  return {ok: true};
}

/**
 * "Mark all reviewed" for one student's paper: every event still waiting gets
 * the same verdict and note, each audited on its own, as one review would be.
 * Events already reviewed keep the note they were given.
 */
export async function reviewFlags(
  user: CurrentUser,
  ids: readonly string[],
  note: string,
): Promise<{ok: boolean; count: number}> {
  const waiting = await prisma.integrityEvent.findMany({
    where: {id: {in: [...ids]}, reviewed: false},
    select: {id: true},
  });
  let count = 0;
  for (const event of waiting) {
    const result = await reviewFlag(user, event.id, note);
    if (result.ok) count += 1;
  }
  return {ok: true, count};
}
