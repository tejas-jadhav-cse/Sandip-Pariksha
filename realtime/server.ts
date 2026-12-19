import {createServer} from 'node:http';
import {IntegrityType, SubmitReason} from '@prisma/client';
import {Server, type Socket} from 'socket.io';
import {createAdapter} from '@socket.io/redis-adapter';
import {loadDotEnv} from '../lib/load-dotenv';
import {getEnv} from '../lib/env';
import {createRedisConnection} from '../lib/redis';
import {logger} from '../lib/logger';
import {clientAddress, readSessionFromCookieHeader} from '../lib/auth/session';
import {VIEW_AS_COOKIE, readCookie} from '../lib/auth/view-as-token';
import {can} from '../lib/rbac';
import {recordIntegrityEvent} from '../lib/attempts/exam';
import {SWEEP_EVERY_MS, sweepExpiredAttempts} from '../lib/attempts/sweep';
import {pingDatabase, prisma} from '../lib/prisma';
import {
  type HealthBody,
  diskCheck,
  diskUsage,
  healthBody,
  healthHttpStatus,
  isStrict,
  timed,
} from '../lib/health/checks';
import {cleanRequestId, recordServerError} from '../lib/server-errors';
import {subscribeIntegrity} from '../lib/live/bus';
import {
  EVENT,
  type ExamJoin,
  type ExtendRequest,
  type HeartbeatReport,
  type IntegrityReport,
  type LobbyJoin,
  type ParticipantRequest,
  type WatchRequest,
  examRoom,
  facultyRoom,
} from '../lib/live/protocol';
import {
  attendance,
  endExam,
  extendTime,
  forceSubmit,
  joinLobby,
  liveContext,
  markDisconnected,
  openLobby,
  pauseExam,
  pausedSince,
  recentIntegrityFeed,
  recordHeartbeat,
  rejoinExam,
  removeParticipant,
  resumeExam,
  startExam,
} from '../lib/live/runtime';

// Must run before getEnv(), which reads process.env lazily on first call.
loadDotEnv();
// Production sets it per container; a developer's process gets its own name in the log too.
process.env.SERVICE_ROLE ??= 'realtime';

const env = getEnv();

/**
 * Socket.IO server for live exams (spec §15).
 *
 * Transport only: every decision — who may join, when the exam starts, what
 * the deadline is — lives in `lib/live/runtime.ts`, so the rules hold whether
 * they are reached over a websocket or from a page load.
 *
 * Two things here are worth reading twice.
 *
 * **Attendance is rebuilt from the database, never accumulated in memory.**
 * With the Redis adapter two instances each see half the sockets, and a
 * teacher who reloads the control room has seen none of them. The database is
 * the one thing every instance and every page agree on.
 *
 * **The overdue sweep runs here too.** It is the worker's job (D-55), but the
 * realtime process is the one that is certainly running during an exam, and a
 * paper that nobody closes is the failure that matters most in this file.
 */
const httpServer = createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0];
  if (path === '/health' || path === '/rt/health') {
    void realtimeHealth(req.url ?? '/').then(({status, body}) => {
      res.writeHead(status, {'content-type': 'application/json', 'cache-control': 'no-store'});
      res.end(JSON.stringify(body));
    });
    return;
  }
  res.writeHead(404, {'content-type': 'application/json'});
  res.end(JSON.stringify({ok: false, error: 'not_found'}));
});

/**
 * The live-exam server's health (Phase 2 §G4.1): the database and Redis it
 * cannot run an exam without, and the disk. 200 unless `?strict=1` and down.
 */
async function realtimeHealth(url: string): Promise<{status: number; body: HealthBody}> {
  const [database, redis, disk] = await Promise.all([
    timed(pingDatabase),
    timed(async () => (await pubClient.ping()) === 'PONG'),
    diskUsage(),
  ]);
  const body = healthBody(
    'realtime',
    {database, redis, disk: diskCheck(disk)},
    {sockets: live.sockets.size},
  );
  return {status: healthHttpStatus(body, isStrict(url)), body};
}

/**
 * Origins a browser may open a socket from.
 *
 * Behind Caddy this is one origin and the list has one entry. In development
 * the web app answers on both `localhost` and `127.0.0.1`, which a browser
 * treats as different hosts — and a student whose page is on one while
 * APP_URL names the other gets a CORS refusal and a lobby that says nothing
 * useful. Both loopback spellings are allowed; nothing else is.
 */
const allowedOrigins = (() => {
  const app = new URL(env.APP_URL);
  const twin = new URL(env.APP_URL);
  if (app.hostname === 'localhost') twin.hostname = '127.0.0.1';
  else if (app.hostname === '127.0.0.1') twin.hostname = 'localhost';
  return [...new Set([app.origin, twin.origin])];
})();

const io = new Server(httpServer, {
  path: '/rt/socket.io',
  cors: {origin: allowedOrigins, credentials: true},
  // 300 students per exam, two concurrent exams (spec §15 Capacity).
  pingInterval: 10_000,
  pingTimeout: 20_000,
});

const pubClient = createRedisConnection();
const subClient = pubClient.duplicate();
io.adapter(createAdapter(pubClient, subClient));

const live = io.of('/live');

interface SocketUser {
  id: string;
  role: string;
  name: string;
}

/** Who this socket is, decided once at connection from the session cookie. */
interface LiveSocket extends Socket {
  data: {
    user?: SocketUser;
    /** The browser session this socket came from: one device per student. */
    sessionId?: string;
    liveExamId?: string;
    /** Set for a student, so a disconnect knows whose paper to mark. */
    studentOf?: string;
  };
}

live.use((socket, next) => {
  void (async () => {
    const session = await readSessionFromCookieHeader(socket.handshake.headers.cookie).catch(
      () => null,
    );
    if (!session || session.user.deletedAt || session.user.status === 'BLOCKED') {
      // A refused socket leaves a trace (SECURITY.md A09): which kind of
      // refusal, from where, and the request ID Caddy put on the handshake.
      const headerBag = new Headers();
      for (const [name, value] of Object.entries(socket.handshake.headers)) {
        if (typeof value === 'string') headerBag.set(name, value);
      }
      logger.warn('realtime.refused', {
        reason: !session ? 'no_session' : session.user.status === 'BLOCKED' ? 'blocked' : 'deleted',
        userId: session?.user.id ?? null,
        ip: clientAddress(headerBag),
        requestId: cleanRequestId(headerBag.get('x-request-id')),
      });
      next(new Error('unauthenticated'));
      return;
    }

    // View as (spec §12.4) is read-only, and a socket is all writes: joining
    // a lobby, starting or ending an exam. This server reads the real session
    // — the super admin's — so a browser carrying a view-as ticket is refused
    // outright, whether or not the ticket is still good. The web app clears a
    // dead ticket on the next page load, so this never outlives a view-as.
    if (readCookie(socket.handshake.headers.cookie, VIEW_AS_COOKIE)) {
      logger.warn('realtime.refused', {reason: 'view_as', userId: session.user.id});
      next(new Error('view-as'));
      return;
    }

    (socket as LiveSocket).data.sessionId = session.id;
    (socket as LiveSocket).data.user = {
      id: session.user.id,
      role: session.user.role,
      name: session.user.student?.fullName ?? session.user.faculty?.name ?? session.user.loginId,
    };
    next();
  })();
});

live.on('connection', (raw) => {
  const socket = raw as LiveSocket;
  const user = socket.data.user!;

  // --- Student: joining the lobby ----------------------------------------
  socket.on(EVENT.lobbyJoin, (payload: LobbyJoin, ack?: (result: unknown) => void) => {
    void (async () => {
      const context = await liveContext(payload?.code ?? '');
      if (!context) {
        ack?.({ok: false, reason: 'not-found'});
        return;
      }

      // The lobby opens by itself once somebody arrives for a scheduled
      // exam: a teacher who forgot to press a button should not keep a hall
      // of students outside.
      await openLobby(context);
      const fresh = (await liveContext(context.id))!;

      if (!(await claimSeat(socket, fresh.id))) {
        ack?.({ok: false, reason: 'second-login'});
        return;
      }

      const result = await joinLobby(fresh, {
        userId: user.id,
        device: payload.device ?? {ua: '', screen: ''},
      });

      if (!result.ok) {
        ack?.(result);
        return;
      }

      socket.data.liveExamId = fresh.id;
      socket.data.studentOf = fresh.id;
      await socket.join(examRoom(fresh.id));
      ack?.(result);

      await broadcastAttendance(fresh.id);
    })();
  });

  // --- Student: back on the exam screen, mid-paper ------------------------
  socket.on(EVENT.examJoin, (payload: ExamJoin, ack?: (result: unknown) => void) => {
    void (async () => {
      const context = await liveContext(payload?.liveExamId ?? '');
      if (!context) {
        ack?.({ok: false, reason: 'not-found'});
        return;
      }

      if (!(await claimSeat(socket, context.id))) {
        ack?.({ok: false, reason: 'second-login'});
        return;
      }

      const rejoined = await rejoinExam(context, user.id);
      if (!rejoined) {
        ack?.({ok: false, reason: 'no-attempt'});
        return;
      }

      socket.data.liveExamId = context.id;
      socket.data.studentOf = context.id;
      await socket.join(examRoom(context.id));

      ack?.({
        ok: true,
        deadlineAt: rejoined.deadlineAt,
        serverNow: new Date().toISOString(),
        paused: context.state === 'PAUSED',
      });

      await broadcastAttendance(context.id);
    })();
  });

  // --- Student: still here, and this is how far I am ----------------------
  socket.on(EVENT.heartbeat, (payload: HeartbeatReport) => {
    void (async () => {
      const liveExamId = socket.data.studentOf;
      if (!liveExamId) return;

      await recordHeartbeat(liveExamId, user.id, {
        answered: Number(payload?.answered ?? 0),
        total: Number(payload?.total ?? 0),
        fullscreen: payload?.fullscreen !== false,
      }).catch(() => undefined);

      // Not broadcast here: 300 students beating every 5 seconds would
      // rebuild the whole picture sixty times a second. The exam is marked
      // dirty and the throttle below sends one update per second instead
      // (spec §15 `attendance:update`).
      dirty.add(liveExamId);
    })();
  });

  // --- Student: something happened the teacher should know about ---------
  socket.on(EVENT.integrity, (payload: IntegrityReport) => {
    void (async () => {
      const liveExamId = socket.data.studentOf;
      if (!liveExamId || !payload?.type) return;
      // Only the event types the schema knows; anything else is a crafted
      // payload, not a browser event (OWASP review, A04).
      if (!Object.values(IntegrityType).includes(payload.type as IntegrityType)) return;

      const attempt = await prisma.attempt.findFirst({
        where: {liveExamId, userId: user.id},
        select: {id: true},
      });
      if (!attempt) return;

      // `recordIntegrityEvent` publishes to the bus itself, and the
      // subscriber below relays it to every teacher watching — including the
      // ones on another instance, and the ones watching an event the web
      // process took over HTTP (D-64).
      const outcome = await recordIntegrityEvent({id: user.id}, attempt.id, {
        type: payload.type as IntegrityType,
        durationMs: payload.durationMs,
        meta: payload.meta,
      });
      if (!outcome) return;

      if (outcome.autoSubmitted) {
        socket.emit(EVENT.examSubmitted, {
          reason: 'FORCED',
          resultUrl: `/s/result/${attempt.id}`,
        });
      }

      await broadcastAttendance(liveExamId);
    })();
  });

  // --- Faculty: watching the control room ---------------------------------
  //
  // Every faculty handler answers, whatever happens: a teacher pressing Start
  // in front of 300 students must hear "it failed, and why" at once, not wait
  // ten seconds for a timeout because a query threw (`safely`).
  socket.on(EVENT.watch, (payload: WatchRequest, ack?: (result: unknown) => void) => {
    void safely('watch', ack, async () => {
      if (!isFaculty(user)) {
        ack?.({ok: false, reason: 'not-allowed'});
        return;
      }
      const context = await liveContext(payload?.liveExamId ?? '');
      if (!context) {
        ack?.({ok: false, reason: 'not-found'});
        return;
      }

      socket.data.liveExamId = context.id;
      await socket.join(facultyRoom(context.id));
      // The feed comes with it, so a reload or a reconnect starts from the
      // record rather than from an empty list (an extra field: older control
      // rooms ignore it).
      const [picture, feed] = await Promise.all([
        attendance(context),
        recentIntegrityFeed(context.id),
      ]);
      ack?.({ok: true, attendance: picture, feed});
    });
  });

  socket.on(EVENT.start, (payload: WatchRequest, ack?: (result: unknown) => void) => {
    void safely('start', ack, async () => {
      const context = await facultyContext(user, payload?.liveExamId);
      if (!context) {
        ack?.({ok: false, reason: 'not-allowed'});
        return;
      }

      const result = await startExam(user.id, context);
      if (!result) {
        ack?.({ok: false, reason: 'not-in-lobby'});
        return;
      }

      // Every student's screen switches at the same moment. Each needs their
      // own attempt id, so this is per-socket rather than a room broadcast.
      const sockets = await live.in(examRoom(context.id)).fetchSockets();
      for (const member of sockets) {
        const userId = (member.data as LiveSocket['data']).user?.id;
        const started = result.started.find((entry) => entry.userId === userId);
        if (!started) continue;

        member.emit(EVENT.examStarted, {
          attemptId: started.attemptId,
          deadlineAt: result.deadlineAt,
          serverNow: new Date().toISOString(),
        });
      }

      ack?.({ok: true, started: result.started.length});
      await broadcastAttendance(context.id);
    });
  });

  socket.on(EVENT.extend, (payload: ExtendRequest, ack?: (result: unknown) => void) => {
    void safely('extend', ack, async () => {
      const context = await facultyContext(user, payload?.liveExamId);
      if (!context) {
        ack?.({ok: false, reason: 'not-allowed'});
        return;
      }

      const minutes = Math.max(1, Math.min(Number(payload?.minutes ?? 0), 120));
      const result = await extendTime(user.id, context, minutes, payload?.userId);
      if (!result) {
        ack?.({ok: false, reason: 'not-live'});
        return;
      }

      const sockets = await live.in(examRoom(context.id)).fetchSockets();
      for (const member of sockets) {
        const userId = (member.data as LiveSocket['data']).user?.id;
        if (!userId || !result.userIds.includes(userId)) continue;
        member.emit(EVENT.examDeadline, {
          deadlineAt: result.deadlineAt,
          serverNow: new Date().toISOString(),
          personal: Boolean(payload?.userId),
        });
      }

      ack?.({ok: true, deadlineAt: result.deadlineAt, students: result.userIds.length});
      await broadcastAttendance(context.id);
    });
  });

  socket.on(
    EVENT.message,
    (payload: WatchRequest & {text: string}, ack?: (result: unknown) => void) => {
      void safely('message', ack, async () => {
        const context = await facultyContext(user, payload?.liveExamId);
        if (!context) {
          ack?.({ok: false, reason: 'not-allowed'});
          return;
        }

        const text = String(payload?.text ?? '')
          .slice(0, 500)
          .trim();
        if (!text) {
          ack?.({ok: false, reason: 'empty'});
          return;
        }

        live.to(examRoom(context.id)).emit(EVENT.examMessage, {
          text,
          at: new Date().toISOString(),
        });
        ack?.({ok: true});
      });
    },
  );

  socket.on(EVENT.pause, (payload: WatchRequest, ack?: (result: unknown) => void) => {
    void safely('pause', ack, async () => {
      const context = await facultyContext(user, payload?.liveExamId);
      if (!context) {
        ack?.({ok: false, reason: 'not-allowed'});
        return;
      }

      const paused = await pauseExam(user.id, context);
      if (paused) {
        pausedAt.set(context.id, Date.now());
        live.to(examRoom(context.id)).emit(EVENT.examPaused, {at: new Date().toISOString()});
      }
      ack?.(paused ? {ok: true} : {ok: false, reason: 'not-live'});
      await broadcastAttendance(context.id);
    });
  });

  socket.on(EVENT.resume, (payload: WatchRequest, ack?: (result: unknown) => void) => {
    void safely('resume', ack, async () => {
      const context = await facultyContext(user, payload?.liveExamId);
      if (!context) {
        ack?.({ok: false, reason: 'not-allowed'});
        return;
      }

      if (context.state !== 'PAUSED') {
        ack?.({ok: false, reason: 'not-paused'});
        return;
      }

      // Memory first (this instance saw the pause); else the pause's audit
      // row, so a restart mid-pause still gives the students their time back.
      const since =
        pausedAt.get(context.id) ?? (await pausedSince(context.id))?.getTime() ?? Date.now();
      pausedAt.delete(context.id);
      const result = await resumeExam(user.id, context, Date.now() - since);

      live.to(examRoom(context.id)).emit(EVENT.examResumed, {
        deadlineAt: result?.deadlineAt ?? null,
        serverNow: new Date().toISOString(),
      });
      ack?.({ok: true, deadlineAt: result?.deadlineAt ?? null});
      await broadcastAttendance(context.id);
    });
  });

  socket.on(EVENT.forceSubmit, (payload: ParticipantRequest, ack?: (r: unknown) => void) => {
    void safely('forceSubmit', ack, async () => {
      const context = await facultyContext(user, payload?.liveExamId);
      if (!context || !payload?.userId) {
        ack?.({ok: false, reason: 'not-allowed'});
        return;
      }
      // The reason is the only account of why a paper was closed early
      // (spec §15), so there is no force-submit without one.
      const note = String(payload.reason ?? '').slice(0, 500).trim();
      if (!note) {
        ack?.({ok: false, reason: 'reason-required'});
        return;
      }

      const attemptId = await forceSubmit(
        user.id,
        context,
        payload.userId,
        SubmitReason.FACULTY_FORCE,
        note,
      );
      if (!attemptId) {
        ack?.({ok: false, reason: 'not-writing'});
        return;
      }
      await tellStudent(context.id, payload.userId, {
        reason: 'FORCED',
        resultUrl: attemptId ? `/s/result/${attemptId}` : null,
      });

      ack?.({ok: true});
      await broadcastAttendance(context.id);
    });
  });

  socket.on(EVENT.remove, (payload: ParticipantRequest, ack?: (r: unknown) => void) => {
    void safely('remove', ack, async () => {
      const context = await facultyContext(user, payload?.liveExamId);
      if (!context || !payload?.userId) {
        ack?.({ok: false, reason: 'not-allowed'});
        return;
      }
      const note = String(payload.reason ?? '').slice(0, 500).trim();
      if (!note) {
        ack?.({ok: false, reason: 'reason-required'});
        return;
      }

      await removeParticipant(user.id, context, payload.userId, note);
      await tellStudent(context.id, payload.userId, {reason: 'REMOVED', resultUrl: null});

      ack?.({ok: true});
      await broadcastAttendance(context.id);
    });
  });

  socket.on(EVENT.end, (payload: WatchRequest, ack?: (result: unknown) => void) => {
    void safely('end', ack, async () => {
      const context = await facultyContext(user, payload?.liveExamId);
      if (!context) {
        ack?.({ok: false, reason: 'not-allowed'});
        return;
      }

      const result = await endExam(user.id, context);

      const sockets = await live.in(examRoom(context.id)).fetchSockets();
      for (const member of sockets) {
        const userId = (member.data as LiveSocket['data']).user?.id;
        if (!userId) continue;
        const attempt = await prisma.attempt.findFirst({
          where: {liveExamId: context.id, userId},
          select: {id: true},
        });
        member.emit(EVENT.examSubmitted, {
          reason: 'FACULTY_END',
          resultUrl: attempt ? `/s/result/${attempt.id}` : null,
        });
      }

      ack?.({ok: true, submitted: result.submitted});
      await broadcastAttendance(context.id);
    });
  });

  socket.on('disconnect', (reason) => {
    void (async () => {
      const liveExamId = socket.data.studentOf;
      if (!liveExamId) return;

      // A reload or a reconnect from the same browser replaces this socket
      // (claimSeat); the student is still here on the new one.
      if (await otherSocketsOf(liveExamId, user.id, socket.id).then((s) => s.length > 0)) return;

      // Their paper and their clock carry on without them (spec §15).
      await markDisconnected(liveExamId, user.id);
      await broadcastAttendance(liveExamId);
      logger.info('realtime.student_disconnect', {userId: user.id, liveExamId, reason});
    })();
  });
});

/**
 * Runs a faculty handler and makes sure it answers. A handler that throws —
 * a database blip, a bad payload — acks `server-error` at once instead of
 * leaving the control room to time out, and is recorded like any other
 * server error. A second ack after one was sent is ignored by Socket.IO.
 */
async function safely(
  event: string,
  ack: ((result: unknown) => void) | undefined,
  run: () => Promise<void>,
): Promise<void> {
  try {
    await run();
  } catch (error: unknown) {
    await recordServerError({service: 'realtime', route: `live:${event}`, error});
    ack?.({ok: false, reason: 'server-error'});
  }
}

/** This student's other sockets in the exam room, on any instance. */
async function otherSocketsOf(liveExamId: string, userId: string, exceptId: string) {
  const sockets = await live.in(examRoom(liveExamId)).fetchSockets();
  return sockets.filter(
    (other) => other.id !== exceptId && (other.data as LiveSocket['data']).user?.id === userId,
  );
}

/**
 * One student, one device (spec §11 SECOND_LOGIN, OWASP review A07).
 *
 * The same browser session coming back — a reload, a reconnect after the
 * network dropped — takes the seat over, and its stale socket is closed. A
 * different session (a friend signed in on another PC) is refused, logged,
 * and shown to the teacher as an integrity event on the student's paper.
 */
async function claimSeat(socket: LiveSocket, liveExamId: string): Promise<boolean> {
  const user = socket.data.user!;
  const others = await otherSocketsOf(liveExamId, user.id, socket.id);
  const elsewhere = others.filter(
    (other) => (other.data as LiveSocket['data']).sessionId !== socket.data.sessionId,
  );

  if (elsewhere.length > 0) {
    logger.warn('realtime.second_login', {userId: user.id, liveExamId});
    const attempt = await prisma.attempt.findFirst({
      where: {liveExamId, userId: user.id},
      select: {id: true},
    });
    if (attempt) {
      await recordIntegrityEvent({id: user.id}, attempt.id, {
        type: IntegrityType.SECOND_LOGIN,
        meta: {ua: String(socket.handshake.headers['user-agent'] ?? '').slice(0, 200)},
      });
    }
    return false;
  }

  for (const stale of others) stale.disconnect(true);
  return true;
}

/** When a pause started, so resuming can give the time back. */
const pausedAt = new Map<string, number>();

function isFaculty(user: SocketUser): boolean {
  return can({id: user.id, role: user.role as never}, 'liveExam.run');
}

/** The exam, if this user is allowed to run it. */
async function facultyContext(user: SocketUser, liveExamId: string | undefined) {
  if (!isFaculty(user) || !liveExamId) return null;
  return liveContext(liveExamId);
}

async function tellStudent(
  liveExamId: string,
  userId: string,
  payload: {reason: string; resultUrl: string | null},
): Promise<void> {
  const sockets = await live.in(examRoom(liveExamId)).fetchSockets();
  for (const member of sockets) {
    if ((member.data as LiveSocket['data']).user?.id === userId) {
      member.emit(EVENT.examSubmitted, payload);
    }
  }
}

/** One picture of the exam, to every teacher watching it. */
async function broadcastAttendance(liveExamId: string): Promise<void> {
  const context = await liveContext(liveExamId);
  if (!context) return;
  live.to(facultyRoom(liveExamId)).emit(EVENT.attendance, await attendance(context));
}

/**
 * Exams whose picture has moved since the last second (spec §15).
 *
 * Heartbeats arrive constantly and each one changes one cell of one row. A
 * broadcast per heartbeat would rebuild the whole attendance from the
 * database sixty times a second for a full hall; one per second per exam
 * keeps a teacher's table alive at a cost that does not grow with the class.
 */
const dirty = new Set<string>();

/**
 * Integrity events, from whichever process recorded them (D-64).
 *
 * A student's browser reports over HTTP so the warning count survives a
 * dropped websocket, which means the web process writes the row and this
 * process has the teacher. Redis carries it across, and the attendance tiles
 * are refreshed with it so the flags count moves at the same moment as the
 * line in the feed.
 */
const unsubscribe = subscribeIntegrity((item) => {
  live.to(facultyRoom(item.liveExamId)).emit(EVENT.integrityEvent, item);
  dirty.add(item.liveExamId);
});

const throttle = setInterval(() => {
  if (dirty.size === 0) return;
  const pending = [...dirty];
  dirty.clear();

  for (const liveExamId of pending) {
    // Nobody is watching this one: skip the rebuild entirely.
    if (live.adapter.rooms.get(facultyRoom(liveExamId))?.size) {
      void broadcastAttendance(liveExamId).catch(() => undefined);
    }
  }
}, 1000);

/**
 * The overdue sweep, again (D-55).
 *
 * It belongs to the worker, and it runs here too because during an exam this
 * is the process that is certainly up. Two sweepers cost one extra query a
 * minute and submit nothing twice.
 */
const sweep = setInterval(() => {
  void sweepExpiredAttempts().catch((error: unknown) => {
    logger.error('realtime.sweep_failed', {
      error: error instanceof Error ? error.message : String(error),
    });
  });
}, SWEEP_EVERY_MS);

httpServer.listen(env.REALTIME_PORT, () => {
  logger.info('realtime.listening', {port: env.REALTIME_PORT});
});

async function shutdown(signal: string): Promise<void> {
  logger.info('realtime.shutdown', {signal});
  clearInterval(sweep);
  clearInterval(throttle);
  unsubscribe();
  await io.close();
  await Promise.allSettled([pubClient.quit(), subClient.quit()]);
  process.exit(0);
}

// Every socket handler is an async function fired with `void`. One that
// throws — a bad payload, a database blip — must cost that one event, not
// the server every student in the exam is connected to. Without a handler,
// Node 22 exits on an unhandled rejection.
// recordServerError writes the log line and the System page's row (G4.5).
process.on('unhandledRejection', (reason: unknown) => {
  void recordServerError({service: 'realtime', route: 'unhandledRejection', error: reason});
});

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
