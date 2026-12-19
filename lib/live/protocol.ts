import type {IntegrityType, ParticipantStatus} from '@prisma/client';

/**
 * The live-exam realtime protocol (spec §15).
 *
 * Shared by the Socket.IO server and the two browsers that talk to it, so an
 * event cannot be renamed on one side only. Payload shapes live here for the
 * same reason.
 *
 * One rule runs through all of it: the SERVER decides. A student's socket
 * asks to join and reports what it is doing; it never tells the server what
 * the time is, whether the exam has started, or whether it is allowed in.
 * Everything a client sends is a request or a report.
 */

export const LIVE_NAMESPACE = '/live';

/** Rooms: every student on an exam, and every teacher watching it. */
export function examRoom(liveExamId: string): string {
  return `exam:${liveExamId}`;
}

export function facultyRoom(liveExamId: string): string {
  return `exam:${liveExamId}:faculty`;
}

// ---------------------------------------------------------------------------
// Student → server
// ---------------------------------------------------------------------------

export interface LobbyJoin {
  code: string;
  device: {ua: string; screen: string; lab?: string};
}

export type JoinRefusal =
  'not-found' | 'not-a-student' | 'wrong-batch' | 'started' | 'ended' | 'second-login';

export type JoinResult =
  {ok: true; exam: LobbyExam; you: LobbyParticipant} | {ok: false; reason: JoinRefusal};

export interface LobbyExam {
  id: string;
  code: string;
  title: string;
  state: 'LOBBY' | 'LIVE' | 'PAUSED' | 'SCHEDULED';
  subject: string;
  totalMarks: number;
  durationMin: number | null;
  sections: number;
  scheduledAt: string;
  /** Set once the exam is running, so a reconnecting student sees the clock. */
  deadlineAt: string | null;
  serverNow: string;
}

export interface LobbyParticipant {
  name: string;
  prn: string;
  className: string;
  joinedAt: string;
  status: ParticipantStatus;
  /** Present once the exam has started: where this student's paper is. */
  attemptId: string | null;
}

/**
 * A student's own browser, back on the exam screen.
 *
 * The lobby page unmounts when the paper opens, taking its socket with it, so
 * the browser that is actually writing has to say who it is again — otherwise
 * the exam room is empty for the whole exam and nothing a teacher presses
 * reaches a single screen.
 */
export interface ExamJoin {
  liveExamId: string;
}

export type ExamJoinResult =
  | {ok: true; deadlineAt: string | null; serverNow: string; paused: boolean}
  | {ok: false; reason: 'not-found' | 'no-attempt'};

export interface HeartbeatReport {
  answered: number;
  total: number;
  currentSection: string | null;
  fullscreen: boolean;
}

export interface IntegrityReport {
  type: IntegrityType;
  durationMs?: number;
  meta?: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Server → student
// ---------------------------------------------------------------------------

export interface ExamStarted {
  attemptId: string;
  deadlineAt: string;
  serverNow: string;
}

export interface DeadlineChanged {
  deadlineAt: string;
  serverNow: string;
  /** True when it moved for this student alone (spec §15 `exam:extend`). */
  personal: boolean;
}

export interface ExamMessage {
  text: string;
  at: string;
}

export interface ExamEnded {
  reason: 'FACULTY_END' | 'TIMER' | 'REMOVED' | 'FORCED';
  resultUrl: string | null;
}

// ---------------------------------------------------------------------------
// Faculty → server
// ---------------------------------------------------------------------------

export interface WatchRequest {
  liveExamId: string;
}

export interface ExtendRequest {
  liveExamId: string;
  minutes: number;
  /** One student, or everybody when absent. */
  userId?: string;
}

export interface ParticipantRequest {
  liveExamId: string;
  userId: string;
  /** Required: the audit record's only account of why (spec §15). */
  reason?: string;
}

/**
 * Why the server said no to a teacher, or why the browser gave up waiting.
 * The control room translates each one (`control.error.*`).
 */
export type FacultyRefusal =
  | 'not-allowed'
  | 'not-found'
  | 'not-in-lobby'
  | 'not-live'
  | 'not-paused'
  | 'not-writing'
  | 'empty'
  | 'reason-required'
  | 'server-error'
  /** Browser side: no answer in time. The action may still have happened. */
  | 'timeout'
  /** Browser side: not connected, so nothing was sent. */
  | 'disconnected';

/** Every faculty request's answer. */
export interface FacultyAck {
  ok: boolean;
  reason?: FacultyRefusal;
  /** `exam:start`: papers opened. */
  started?: number;
  /** `exam:end`: papers submitted. */
  submitted?: number;
  /** `exam:extend`, `exam:resume`: the new deadline. */
  deadlineAt?: string | null;
  /** `exam:extend`: students whose time moved. */
  students?: number;
}

/** `faculty:watch`'s answer: the picture, and the recent integrity feed. */
export interface WatchAck extends FacultyAck {
  attendance?: AttendanceUpdate;
  feed?: IntegrityFeedItem[];
}

// ---------------------------------------------------------------------------
// Server → faculty
// ---------------------------------------------------------------------------

export interface AttendanceRow {
  userId: string;
  name: string;
  prn: string;
  division: string;
  status: ParticipantStatus | 'ABSENT';
  joinedAt: string | null;
  lastSeenAt: string | null;
  device: string | null;
  fullscreen: boolean;
  /** Live progress, from the student's heartbeat. */
  answered: number;
  total: number;
  warnings: number;
  attemptId: string | null;
  extraSeconds: number;
}

export interface AttendanceUpdate {
  liveExamId: string;
  state: LobbyExam['state'] | 'ENDED' | 'DRAFT';
  allowed: number;
  present: number;
  absent: number;
  notFullscreen: number;
  writing: number;
  submitted: number;
  disconnected: number;
  autoSubmitted: number;
  flags: number;
  deadlineAt: string | null;
  serverNow: string;
  rows: AttendanceRow[];
}

export interface IntegrityFeedItem {
  userId: string;
  name: string;
  prn: string;
  type: IntegrityType;
  at: string;
  countsAsWarning: boolean;
  warnings: number;
}

// ---------------------------------------------------------------------------
// Event names
// ---------------------------------------------------------------------------

export const EVENT = {
  // student → server
  lobbyJoin: 'lobby:join',
  examJoin: 'exam:join',
  heartbeat: 'heartbeat',
  integrity: 'integrity',

  // server → student
  examStarted: 'exam:started',
  examDeadline: 'exam:deadline',
  examMessage: 'exam:message',
  examPaused: 'exam:paused',
  examResumed: 'exam:resumed',
  examSubmitted: 'exam:submitted',

  // faculty → server
  watch: 'faculty:watch',
  start: 'exam:start',
  extend: 'exam:extend',
  message: 'exam:message:send',
  pause: 'exam:pause',
  resume: 'exam:resume',
  forceSubmit: 'participant:forceSubmit',
  remove: 'participant:remove',
  end: 'exam:end',

  // server → faculty
  attendance: 'attendance:update',
  integrityEvent: 'integrity:event',
} as const;
