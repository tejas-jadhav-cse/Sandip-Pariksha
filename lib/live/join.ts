import {LiveState} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
import {prisma} from '../prisma';
import {countRate, overRate} from '../rate-limit';
import {isExamCode, normaliseExamCode} from './code';

/**
 * Turning a typed code into a door (v2 §5).
 *
 * A code never lets anyone in on its own: the student is signed in with
 * their own PRN, and the exam must be one of their batches'. Every way a code
 * can fail to be theirs — mistyped, never issued, a draft, another class's
 * exam — answers the same "That code doesn't match an exam you can join", so
 * the answer says nothing about which exams exist. Only a real exam of their
 * own that has already started gets its own message, because that is the M9
 * rule (no late joiners) said at the first step instead of the last.
 *
 * Rate-limited per account and, where the address is known (behind Caddy),
 * per IP: 10 codes a minute that match nothing, after which every try is
 * refused until the minute is up.
 */

/** Set when a student ticks the instructions box; the lobby looks for it. */
export const ACK_COOKIE = 'live-ack';

export const JOIN_LIMIT = {tries: 10, windowSeconds: 60} as const;

export type JoinOutcome =
  | {ok: true; code: string; href: string; title: string}
  | {ok: false; reason: 'nomatch' | 'started' | 'limited'};

export async function resolveJoinCode(
  user: CurrentUser,
  typed: string,
  ip: string | null | undefined,
): Promise<JoinOutcome> {
  const buckets = [`join:user:${user.id}`, ...(ip ? [`join:ip:${ip}`] : [])];
  const over = await Promise.all(buckets.map((bucket) => overRate(bucket, JOIN_LIMIT.tries)));
  if (over.includes(true)) return {ok: false, reason: 'limited'};

  const outcome = await resolve(user, typed);
  // Only a code that did not open anything counts: guessing is a run of
  // failures, while one real join is checked again on the instructions page
  // and on the way into the lobby.
  if (!outcome.ok && outcome.reason === 'nomatch') {
    await Promise.all(buckets.map((bucket) => countRate(bucket, JOIN_LIMIT.windowSeconds)));
  }
  return outcome;
}

async function resolve(user: CurrentUser, typed: string): Promise<JoinOutcome> {
  const code = normaliseExamCode(typed);
  if (!isExamCode(code) || !user.student) return {ok: false, reason: 'nomatch'};

  const exam = await prisma.liveExam.findUnique({
    where: {code},
    select: {id: true, code: true, title: true, state: true, batchIds: true},
  });
  if (!exam || exam.state === LiveState.DRAFT) return {ok: false, reason: 'nomatch'};

  const mine = await prisma.batchStudent.count({
    where: {studentId: user.id, batchId: {in: exam.batchIds}},
  });
  if (mine === 0) return {ok: false, reason: 'nomatch'};

  const started =
    exam.state === LiveState.LIVE ||
    exam.state === LiveState.PAUSED ||
    exam.state === LiveState.ENDED;
  if (started) {
    // Someone who was in the lobby when it started and dropped out may come
    // back to their paper (spec §15); nobody else may come in.
    const wasThere = await prisma.liveParticipant.findUnique({
      where: {liveExamId_userId: {liveExamId: exam.id, userId: user.id}},
      select: {userId: true},
    });
    if (!wasThere || exam.state === LiveState.ENDED) return {ok: false, reason: 'started'};
    return {ok: true, code: exam.code, href: `/s/live/${exam.code}`, title: exam.title};
  }

  return {
    ok: true,
    code: exam.code,
    href: `/s/live/${exam.code}/instructions`,
    title: exam.title,
  };
}

/** The title to greet a signed-out visitor with, or null. Nothing else. */
export async function joinTitle(typed: string): Promise<string | null> {
  const code = normaliseExamCode(typed);
  if (!isExamCode(code)) return null;
  const exam = await prisma.liveExam.findUnique({
    where: {code},
    select: {title: true, state: true},
  });
  return exam && exam.state !== LiveState.DRAFT ? exam.title : null;
}

export type TodayState = 'upcoming' | 'lobby' | 'live' | 'ended';

export interface TodayExam {
  code: string;
  title: string;
  scheduledAt: Date;
  state: TodayState;
  minutesToStart: number;
  canJoin: boolean;
}

/** Live exams scheduled today (Kolkata) for this student's batches. */
export async function todayForStudent(userId: string, now = new Date()): Promise<TodayExam[]> {
  const batches = await prisma.batchStudent.findMany({
    where: {studentId: userId},
    select: {batchId: true},
  });
  if (batches.length === 0) return [];

  const day = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Kolkata'}).format(now);
  const start = new Date(`${day}T00:00:00+05:30`);
  const end = new Date(start.getTime() + 24 * 3600 * 1000);

  const exams = await prisma.liveExam.findMany({
    where: {
      batchIds: {hasSome: batches.map((row) => row.batchId)},
      state: {not: LiveState.DRAFT},
      scheduledAt: {gte: start, lt: end},
    },
    orderBy: {scheduledAt: 'asc'},
    select: {code: true, title: true, scheduledAt: true, state: true},
  });

  return exams.map((exam) => {
    const state: TodayState =
      exam.state === LiveState.ENDED
        ? 'ended'
        : exam.state === LiveState.LIVE || exam.state === LiveState.PAUSED
          ? 'live'
          : exam.state === LiveState.LOBBY
            ? 'lobby'
            : 'upcoming';
    return {
      code: exam.code,
      title: exam.title,
      scheduledAt: exam.scheduledAt,
      state,
      minutesToStart: Math.max(0, Math.ceil((exam.scheduledAt.getTime() - now.getTime()) / 60_000)),
      // The lobby accepts a student from scheduling until the start.
      canJoin: state === 'lobby' || state === 'upcoming',
    };
  });
}
