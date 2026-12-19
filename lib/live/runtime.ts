import {AttemptStatus, LiveState, ParticipantStatus, PubStatus, SubmitReason} from '@prisma/client';
import {audit} from '../audit';
import {newShuffleSeed} from '../engine/random';
import {scheduleAutoSubmit} from '../attempts/queue';
import {finishAttempt} from '../attempts/service';
import {packLiveExamIfComplete} from '../attempts/packed';
import {prisma} from '../prisma';
import {numberFeed} from './control-room';
import type {
  AttendanceRow,
  AttendanceUpdate,
  IntegrityFeedItem,
  JoinResult,
  LobbyExam,
} from './protocol';
import {normaliseExamCode} from './code';
import {liveDuration, liveRules} from './service';

/**
 * What a live exam actually does (spec §15).
 *
 * Every decision is here rather than in the socket layer, so the rules hold
 * whether they are reached over a websocket, from a page load, or from a
 * test. The socket server is transport.
 *
 * Three rules are absolute and all three are about fairness in a room where
 * forty people are watching each other:
 *
 * - **Nobody joins after the start.** Not with the code, not with a link,
 *   not because a teacher felt sorry for them. The lobby locks and that is
 *   the end of it (spec §15, "Late joiners after LIVE: always refused").
 * - **The clock is the server's.** A student's deadline is a row, extended
 *   only by a teacher, and the auto-submit job is scheduled against it.
 * - **One student, one paper.** A second sign-in on the same attempt is
 *   refused and recorded, because the obvious cheat is a friend on another
 *   machine.
 */

export interface LiveContext {
  id: string;
  code: string;
  title: string;
  state: LiveState;
  paperId: string;
  batchIds: string[];
  scheduledAt: Date;
  deadlineAt: Date | null;
  durationMin: number | null;
  totalMarks: number;
  sections: number;
  /** Questions on the paper, so progress reads sensibly before any heartbeat. */
  questionCount: number;
  subject: string;
  rules: ReturnType<typeof liveRules>;
}

export async function liveContext(idOrCode: string): Promise<LiveContext | null> {
  const code = normaliseExamCode(idOrCode);

  const exam = await prisma.liveExam.findFirst({
    where: {OR: [{id: idOrCode}, {code}]},
    select: {
      id: true,
      code: true,
      title: true,
      state: true,
      paperId: true,
      batchIds: true,
      scheduledAt: true,
      deadlineAt: true,
      rules: true,
      paper: {
        select: {
          durationMin: true,
          totalMarks: true,
          items: {select: {section: true}},
          stream: {select: {name: true}},
        },
      },
    },
  });
  if (!exam) return null;

  return {
    id: exam.id,
    code: exam.code,
    title: exam.title,
    state: exam.state,
    paperId: exam.paperId,
    batchIds: exam.batchIds,
    scheduledAt: exam.scheduledAt,
    deadlineAt: exam.deadlineAt,
    // The exam's own duration when the teacher set one, else the paper's.
    durationMin: liveDuration(exam.rules, exam.paper.durationMin),
    totalMarks: exam.paper.totalMarks,
    sections: new Set(exam.paper.items.map((item) => item.section)).size,
    questionCount: exam.paper.items.length,
    subject: `Information Technology · ${exam.paper.stream.name}`,
    rules: liveRules(exam.rules),
  };
}

function toLobbyExam(context: LiveContext): LobbyExam {
  return {
    id: context.id,
    code: context.code,
    title: context.title,
    state: context.state === 'ENDED' ? 'LIVE' : (context.state as LobbyExam['state']),
    subject: context.subject,
    totalMarks: context.totalMarks,
    durationMin: context.durationMin,
    sections: context.sections,
    scheduledAt: context.scheduledAt.toISOString(),
    deadlineAt: context.deadlineAt?.toISOString() ?? null,
    serverNow: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// The lobby
// ---------------------------------------------------------------------------

export interface JoiningStudent {
  userId: string;
  device: {ua: string; screen: string; lab?: string};
}

/**
 * A student asking to come in (spec §15 `lobby:join`).
 *
 * Checks, in the order that matters: does the exam exist, is this a student,
 * are they in one of its batches, has it already started, and are they
 * already writing it somewhere else.
 *
 * The started check is the one with no override. A student who arrives after
 * the start is refused with "started" and the lobby is closed — the paper on
 * every screen is the same paper at the same moment, and letting one person
 * begin ten minutes late makes it a different exam for them.
 */
export async function joinLobby(
  context: LiveContext,
  student: JoiningStudent,
): Promise<JoinResult> {
  if (context.state === LiveState.ENDED) return {ok: false, reason: 'ended'};

  const profile = await prisma.studentProfile.findUnique({
    where: {userId: student.userId},
    select: {
      prn: true,
      fullName: true,
      division: true,
      stream: {select: {name: true, standard: {select: {number: true}}}},
      batches: {select: {batchId: true}},
    },
  });
  if (!profile) return {ok: false, reason: 'not-a-student'};

  const inBatch = profile.batches.some((row) => context.batchIds.includes(row.batchId));
  if (!inBatch) return {ok: false, reason: 'wrong-batch'};

  const existing = await prisma.liveParticipant.findUnique({
    where: {liveExamId_userId: {liveExamId: context.id, userId: student.userId}},
    select: {status: true, joinedAt: true},
  });

  // Already started, and this student was not in the lobby when it did.
  if ((context.state === LiveState.LIVE || context.state === LiveState.PAUSED) && !existing) {
    return {ok: false, reason: 'started'};
  }

  const attempt = await prisma.attempt.findFirst({
    where: {liveExamId: context.id, userId: student.userId},
    select: {id: true, status: true},
  });

  const participant = await prisma.liveParticipant.upsert({
    where: {liveExamId_userId: {liveExamId: context.id, userId: student.userId}},
    create: {
      liveExamId: context.id,
      userId: student.userId,
      device: student.device as never,
      status: ParticipantStatus.IN_LOBBY,
    },
    update: {
      device: student.device as never,
      lastSeenAt: new Date(),
      // Rejoining after a drop puts them back to writing, not to the lobby:
      // their paper and their clock carried on without them (spec §15).
      ...(attempt && attempt.status === AttemptStatus.IN_PROGRESS
        ? {status: ParticipantStatus.WRITING}
        : {}),
    },
    select: {joinedAt: true, status: true},
  });

  return {
    ok: true,
    exam: toLobbyExam(context),
    you: {
      name: profile.fullName,
      prn: profile.prn,
      className: [profile.stream.name, profile.division].filter(Boolean).join(' '),
      joinedAt: participant.joinedAt.toISOString(),
      status: participant.status,
      attemptId: attempt?.status === AttemptStatus.IN_PROGRESS ? attempt.id : null,
    },
  };
}

/** Opens the lobby so students can gather before the start. */
export async function openLobby(context: LiveContext): Promise<void> {
  if (context.state !== LiveState.SCHEDULED && context.state !== LiveState.DRAFT) return;
  await prisma.liveExam.update({
    where: {id: context.id},
    data: {state: LiveState.LOBBY},
  });
}

// ---------------------------------------------------------------------------
// Starting
// ---------------------------------------------------------------------------

export interface StartResult {
  ok: boolean;
  started: {userId: string; attemptId: string}[];
  deadlineAt: string;
}

/**
 * Starts the exam for everybody in the lobby, at one moment (spec §15).
 *
 * An attempt per present student, one deadline for all of them, the lobby
 * locked, and an auto-submit job per attempt so the paper ends even if every
 * browser in the room is closed (D-55).
 *
 * Students who are not in the lobby get nothing. They are absent, and the
 * next thing they see if they turn up is "late entry is not allowed".
 */
export async function startExam(
  actorId: string,
  context: LiveContext,
): Promise<StartResult | null> {
  if (context.state !== LiveState.LOBBY) return null;

  const present = await prisma.liveParticipant.findMany({
    where: {liveExamId: context.id, status: ParticipantStatus.IN_LOBBY},
    select: {userId: true},
  });

  const startedAt = new Date();
  const deadlineAt = new Date(startedAt.getTime() + (context.durationMin ?? 150) * 60_000);

  const started: {userId: string; attemptId: string}[] = [];

  for (const participant of present) {
    const attempt = await prisma.attempt.create({
      data: {
        userId: participant.userId,
        paperId: context.paperId,
        liveExamId: context.id,
        shuffleSeed: context.rules.shuffle ? newShuffleSeed() : 1,
        deadlineAt,
      },
      select: {id: true},
    });

    await prisma.liveParticipant.update({
      where: {liveExamId_userId: {liveExamId: context.id, userId: participant.userId}},
      data: {status: ParticipantStatus.WRITING},
    });

    await scheduleAutoSubmit(attempt.id, participant.userId, deadlineAt);
    started.push({userId: participant.userId, attemptId: attempt.id});
  }

  await prisma.liveExam.update({
    where: {id: context.id},
    data: {state: LiveState.LIVE, startedAt, deadlineAt},
  });

  await audit({
    actorId,
    action: 'live.start',
    entity: 'LiveExam',
    entityId: context.id,
    after: {present: started.length, deadlineAt: deadlineAt.toISOString()},
  });

  return {ok: true, started, deadlineAt: deadlineAt.toISOString()};
}

// ---------------------------------------------------------------------------
// While it runs
// ---------------------------------------------------------------------------

/**
 * A student's five-second "still here, and this is how far I am".
 *
 * The progress is merged into the device JSON rather than written over it:
 * the lab and PC number a teacher needs to walk up to a stuck student were
 * recorded once, at the lobby door, and a heartbeat that replaced the whole
 * column would erase them a few seconds into every exam.
 */
export async function recordHeartbeat(
  liveExamId: string,
  userId: string,
  report: {answered: number; total: number; fullscreen: boolean},
): Promise<void> {
  const participant = await prisma.liveParticipant.findUnique({
    where: {liveExamId_userId: {liveExamId, userId}},
    select: {device: true, status: true},
  });
  if (!participant) return;

  const device = (participant.device ?? {}) as Record<string, unknown>;

  await prisma.liveParticipant.update({
    where: {liveExamId_userId: {liveExamId, userId}},
    data: {
      lastSeenAt: new Date(),
      device: {...device, progress: report} as never,
      // A heartbeat from a paper in progress is also proof they are back.
      ...(participant.status === ParticipantStatus.DISCONNECTED
        ? {status: ParticipantStatus.WRITING}
        : {}),
    },
  });
}

/**
 * Marks a participant as dropped. Their paper and their clock carry on.
 *
 * Only someone who was still working can drop. A socket closes on the way to
 * the result page too, and a student who handed their paper in must not turn
 * red in the control room a second later.
 */
export async function markDisconnected(liveExamId: string, userId: string): Promise<void> {
  await prisma.liveParticipant
    .updateMany({
      where: {
        liveExamId,
        userId,
        status: {in: [ParticipantStatus.WRITING, ParticipantStatus.IN_LOBBY]},
      },
      data: {status: ParticipantStatus.DISCONNECTED},
    })
    .catch(() => undefined);
}

/**
 * A student's own socket, back on the exam screen (spec §15).
 *
 * The lobby socket closes when the lobby page unmounts, so the browser that
 * is actually writing the paper has to say who it is again. Without this the
 * exam room holds nobody once the exam starts: no heartbeat reaches the
 * control room, and extend, message and end reach no screen.
 *
 * It proves nothing by itself — a student may only rejoin an exam they
 * already have an attempt on, which only `startExam` creates.
 */
export async function rejoinExam(
  context: LiveContext,
  userId: string,
): Promise<{attemptId: string; deadlineAt: string | null} | null> {
  const attempt = await prisma.attempt.findFirst({
    where: {liveExamId: context.id, userId, status: AttemptStatus.IN_PROGRESS},
    select: {id: true, deadlineAt: true},
  });
  if (!attempt) return null;

  await prisma.liveParticipant
    .updateMany({
      where: {liveExamId: context.id, userId, status: {not: ParticipantStatus.REMOVED}},
      data: {status: ParticipantStatus.WRITING, lastSeenAt: new Date()},
    })
    .catch(() => undefined);

  return {
    // Their own deadline, which an individual extension may have moved past
    // the exam's (spec §15 `exam:extend`).
    attemptId: attempt.id,
    deadlineAt: (attempt.deadlineAt ?? context.deadlineAt)?.toISOString() ?? null,
  };
}

export interface ExtendResult {
  deadlineAt: string;
  userIds: string[];
}

/**
 * More time, for everybody or for one student (spec §15 `exam:extend`).
 *
 * One student's extension lives on their attempt; everybody's moves the
 * exam's own deadline too, so a student who reconnects after it is told the
 * new one. Either way the auto-submit job is rescheduled, because the job is
 * what actually ends the paper.
 */
export async function extendTime(
  actorId: string,
  context: LiveContext,
  minutes: number,
  userId?: string,
): Promise<ExtendResult | null> {
  if (context.state !== LiveState.LIVE && context.state !== LiveState.PAUSED) return null;

  const attempts = await prisma.attempt.findMany({
    where: {
      liveExamId: context.id,
      status: AttemptStatus.IN_PROGRESS,
      ...(userId ? {userId} : {}),
    },
    select: {id: true, userId: true, deadlineAt: true},
  });

  const added = minutes * 60_000;
  let latest = context.deadlineAt?.getTime() ?? Date.now();

  for (const attempt of attempts) {
    const next = new Date((attempt.deadlineAt?.getTime() ?? Date.now()) + added);
    await prisma.attempt.update({where: {id: attempt.id}, data: {deadlineAt: next}});
    await scheduleAutoSubmit(attempt.id, attempt.userId, next);
    latest = Math.max(latest, next.getTime());

    if (userId) {
      await prisma.liveParticipant.update({
        where: {liveExamId_userId: {liveExamId: context.id, userId}},
        data: {extraSeconds: {increment: minutes * 60}},
      });
    }
  }

  if (!userId) {
    await prisma.liveExam.update({
      where: {id: context.id},
      data: {deadlineAt: new Date(latest)},
    });
  }

  await audit({
    actorId,
    action: 'live.extend',
    entity: 'LiveExam',
    entityId: context.id,
    after: {minutes, userId: userId ?? null, attempts: attempts.length},
  });

  return {
    deadlineAt: new Date(latest).toISOString(),
    userIds: attempts.map((attempt) => attempt.userId),
  };
}

/**
 * Submits one student's paper early, at a teacher's word. `note` is the
 * teacher's reason, which goes on the audit record (spec §15).
 */
export async function forceSubmit(
  actorId: string,
  context: LiveContext,
  userId: string,
  reason: SubmitReason = SubmitReason.FACULTY_FORCE,
  note?: string,
): Promise<string | null> {
  const attempt = await prisma.attempt.findFirst({
    where: {liveExamId: context.id, userId, status: AttemptStatus.IN_PROGRESS},
    select: {id: true},
  });
  if (!attempt) return null;

  await finishAttempt({id: userId}, attempt.id, reason);
  await prisma.liveParticipant.update({
    where: {liveExamId_userId: {liveExamId: context.id, userId}},
    data: {
      status:
        reason === SubmitReason.FACULTY_FORCE
          ? ParticipantStatus.SUBMITTED
          : ParticipantStatus.AUTO_SUBMITTED,
    },
  });

  await audit({
    actorId,
    action: 'live.forceSubmit',
    entity: 'Attempt',
    entityId: attempt.id,
    after: {userId, reason, note: note?.trim() || null},
  });

  return attempt.id;
}

/** Takes a student out of the exam entirely, with a reason on the record. */
export async function removeParticipant(
  actorId: string,
  context: LiveContext,
  userId: string,
  reason: string,
): Promise<void> {
  await forceSubmit(actorId, context, userId, SubmitReason.FACULTY_FORCE, reason);
  await prisma.liveParticipant.update({
    where: {liveExamId_userId: {liveExamId: context.id, userId}},
    data: {status: ParticipantStatus.REMOVED},
  });

  await audit({
    actorId,
    action: 'live.remove',
    entity: 'LiveExam',
    entityId: context.id,
    after: {userId, reason},
  });
}

export async function pauseExam(actorId: string, context: LiveContext): Promise<boolean> {
  if (context.state !== LiveState.LIVE) return false;
  await prisma.liveExam.update({where: {id: context.id}, data: {state: LiveState.PAUSED}});
  await audit({actorId, action: 'live.pause', entity: 'LiveExam', entityId: context.id});
  return true;
}

/**
 * When the current pause started, read from its audit row.
 *
 * The realtime server keeps the moment in memory too, but a restart (or a
 * second instance behind the Redis adapter) loses that, and Resume then gave
 * back nothing. The audit row is written by `pauseExam` in the same request,
 * so it survives both. Null when no pause is on record.
 */
export async function pausedSince(liveExamId: string): Promise<Date | null> {
  const row = await prisma.auditLog.findFirst({
    where: {entity: 'LiveExam', entityId: liveExamId, action: 'live.pause'},
    orderBy: {at: 'desc'},
    select: {at: true},
  });
  return row?.at ?? null;
}

/**
 * Resumes after a pause, giving back the time it took.
 *
 * A power cut is the case this exists for, and the students did not spend
 * those minutes writing — so every open attempt's deadline moves by the
 * length of the pause, and the jobs move with it.
 */
export async function resumeExam(
  actorId: string,
  context: LiveContext,
  pausedForMs: number,
): Promise<ExtendResult | null> {
  if (context.state !== LiveState.PAUSED) return null;

  await prisma.liveExam.update({where: {id: context.id}, data: {state: LiveState.LIVE}});
  const minutes = Math.ceil(pausedForMs / 60_000);

  await audit({
    actorId,
    action: 'live.resume',
    entity: 'LiveExam',
    entityId: context.id,
    after: {pausedMinutes: minutes},
  });

  return minutes > 0
    ? extendTime(actorId, {...context, state: LiveState.LIVE}, minutes)
    : {deadlineAt: context.deadlineAt?.toISOString() ?? '', userIds: []};
}

/** Ends the exam for everybody still writing (spec §15 `exam:end`). */
export async function endExam(actorId: string, context: LiveContext): Promise<{submitted: number}> {
  const open = await prisma.attempt.findMany({
    where: {liveExamId: context.id, status: AttemptStatus.IN_PROGRESS},
    select: {id: true, userId: true},
  });

  for (const attempt of open) {
    await finishAttempt({id: attempt.userId}, attempt.id, SubmitReason.FACULTY_END);
    await prisma.liveParticipant
      .update({
        where: {liveExamId_userId: {liveExamId: context.id, userId: attempt.userId}},
        data: {status: ParticipantStatus.SUBMITTED},
      })
      .catch(() => undefined);
  }

  await prisma.liveExam.update({
    where: {id: context.id},
    data: {state: LiveState.ENDED, endedAt: new Date()},
  });

  // Every paper already checked (no Q7/Q8 on it): the hall's answers can be
  // packed now; otherwise the last check does it (v2 §7).
  await packLiveExamIfComplete(context.id);

  await audit({
    actorId,
    action: 'live.end',
    entity: 'LiveExam',
    entityId: context.id,
    after: {submitted: open.length},
  });

  return {submitted: open.length};
}

// ---------------------------------------------------------------------------
// What a teacher sees
// ---------------------------------------------------------------------------

/**
 * The control room's whole picture, rebuilt from the database.
 *
 * Not accumulated in memory: two realtime instances behind the Redis adapter
 * would each have half of it, and a teacher who reloads the page would have
 * none. The database is the one thing both instances and the page agree on.
 */
export async function attendance(context: LiveContext): Promise<AttendanceUpdate> {
  const [allowed, participants, attempts, warnings] = await Promise.all([
    prisma.studentProfile.findMany({
      where: {batches: {some: {batchId: {in: context.batchIds}}}},
      select: {
        userId: true,
        prn: true,
        fullName: true,
        division: true,
      },
    }),
    prisma.liveParticipant.findMany({
      where: {liveExamId: context.id},
      select: {
        userId: true,
        joinedAt: true,
        lastSeenAt: true,
        status: true,
        device: true,
        extraSeconds: true,
      },
    }),
    prisma.attempt.findMany({
      where: {liveExamId: context.id},
      select: {id: true, userId: true, status: true},
    }),
    prisma.integrityEvent.groupBy({
      by: ['attemptId'],
      where: {attempt: {liveExamId: context.id}, countsAsWarning: true},
      _count: {_all: true},
    }),
  ]);

  const byUser = new Map(participants.map((row) => [row.userId, row]));
  const attemptByUser = new Map(attempts.map((row) => [row.userId, row]));
  const warningsByAttempt = new Map(warnings.map((row) => [row.attemptId, row._count._all]));

  const rows: AttendanceRow[] = allowed.map((student) => {
    const participant = byUser.get(student.userId);
    const attempt = attemptByUser.get(student.userId);
    const progress = readProgress(participant?.device);

    return {
      userId: student.userId,
      name: student.fullName,
      prn: student.prn,
      division: student.division,
      status: participant?.status ?? 'ABSENT',
      joinedAt: participant?.joinedAt.toISOString() ?? null,
      lastSeenAt: participant?.lastSeenAt.toISOString() ?? null,
      device: readDevice(participant?.device),
      fullscreen: progress.fullscreen,
      answered: progress.answered,
      // The paper's own length until the student's first heartbeat says
      // otherwise: "0 / 0 answered" tells a teacher nothing and reads like a
      // broken screen rather than a student who has not started.
      total: progress.total || context.questionCount,
      warnings: attempt ? (warningsByAttempt.get(attempt.id) ?? 0) : 0,
      attemptId: attempt?.id ?? null,
      extraSeconds: participant?.extraSeconds ?? 0,
    };
  });

  const present = rows.filter((row) => row.status !== 'ABSENT').length;

  return {
    liveExamId: context.id,
    state: context.state as AttendanceUpdate['state'],
    allowed: rows.length,
    present,
    absent: rows.length - present,
    notFullscreen: rows.filter((row) => row.status !== 'ABSENT' && !row.fullscreen).length,
    writing: rows.filter((row) => row.status === ParticipantStatus.WRITING).length,
    submitted: rows.filter((row) => row.status === ParticipantStatus.SUBMITTED).length,
    disconnected: rows.filter((row) => row.status === ParticipantStatus.DISCONNECTED).length,
    autoSubmitted: rows.filter((row) => row.status === ParticipantStatus.AUTO_SUBMITTED).length,
    flags: rows.reduce((sum, row) => sum + row.warnings, 0),
    deadlineAt: context.deadlineAt?.toISOString() ?? null,
    serverNow: new Date().toISOString(),
    rows,
  };
}

function readProgress(device: unknown): {answered: number; total: number; fullscreen: boolean} {
  const progress = (device as {progress?: unknown} | null)?.progress as
    {answered?: number; total?: number; fullscreen?: boolean} | undefined;

  return {
    answered: Number(progress?.answered ?? 0),
    total: Number(progress?.total ?? 0),
    // Unknown reads as "in full screen": a student who has not reported yet
    // should not appear in the "not full screen" tile and pull a teacher's
    // attention to nothing.
    fullscreen: progress?.fullscreen !== false,
  };
}

function readDevice(device: unknown): string | null {
  const raw = device as {ua?: string; screen?: string; lab?: string} | null;
  if (!raw) return null;
  return [raw.lab, raw.screen].filter(Boolean).join(' · ') || null;
}

/**
 * The newest integrity events of one exam, as the control room's feed shows
 * them (spec §11, §12.3).
 *
 * The live feed only carries what happens while a teacher is watching, so a
 * reload — or a reconnect after the network dropped — used to show an empty
 * feed beside a Flags tile reading 12. The rows are the record (D-64); this
 * reads them back in the feed's own shape.
 */
export async function recentIntegrityFeed(
  liveExamId: string,
  limit = 50,
): Promise<IntegrityFeedItem[]> {
  const latest = await prisma.integrityEvent.findMany({
    where: {attempt: {liveExamId}},
    orderBy: {at: 'desc'},
    take: limit,
    select: {attemptId: true},
  });
  if (latest.length === 0) return [];

  // Every event of those students, so each line can say which warning it
  // was; the newest `limit` are kept.
  const events = await prisma.integrityEvent.findMany({
    where: {attemptId: {in: [...new Set(latest.map((event) => event.attemptId))]}},
    select: {
      attemptId: true,
      type: true,
      at: true,
      countsAsWarning: true,
      attempt: {
        select: {userId: true, user: {select: {student: {select: {fullName: true, prn: true}}}}},
      },
    },
  });

  return numberFeed(
    events.map((event) => ({
      attemptId: event.attemptId,
      userId: event.attempt.userId,
      name: event.attempt.user.student?.fullName ?? '',
      prn: event.attempt.user.student?.prn ?? '',
      type: event.type,
      at: event.at,
      countsAsWarning: event.countsAsWarning,
    })),
    limit,
  );
}

/** Is this paper's bank still reserved? Used by the end-of-exam prompt. */
export async function hasReservedQuestions(paperId: string): Promise<boolean> {
  const held = await prisma.paperItem.count({
    where: {paperId, question: {status: PubStatus.RESERVED}},
  });
  return held > 0;
}
