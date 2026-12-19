/**
 * Live-exam attendance for one batch (spec §14.3).
 *
 * For each live exam the batch was invited to and that has started: how
 * many of the batch's students were allowed in, how many sat it, how many
 * were absent, and what they averaged on Q1–Q6 — the part marked the moment
 * a paper is handed in. Pure, so it is unit-tested; lib/analytics/batch.ts
 * runs the queries and hands the rows in.
 *
 * "Present" is the control room's own rule (lib/live/report.ts): a student
 * who came into the lobby and has a paper for the exam. Everyone else in
 * the batch is absent. Allowed is the batch as it is now, which is also what
 * the control room's results count.
 */

export interface AttendanceExam {
  id: string;
  title: string;
  code: string;
  state: string;
  scheduledAt: Date;
  startedAt: Date | null;
  paperId: string;
}

export interface AttendanceParticipant {
  liveExamId: string;
  userId: string;
}

export interface AttendanceAttempt {
  liveExamId: string;
  userId: string;
  status: string;
  scoreAuto: number | null;
}

/** One question on an exam's paper: its type and what it is worth. */
export interface AttendanceItem {
  paperId: string;
  type: string;
  marks: number;
}

export interface LiveAttendanceRow {
  id: string;
  title: string;
  code: string;
  state: string;
  /** When it started, or was scheduled to. */
  at: Date;
  allowed: number;
  present: number;
  absent: number;
  /** Submitted papers with a Q1–Q6 score. */
  scored: number;
  /** Mean Q1–Q6 marks of those, or null before any. */
  averageAuto: number | null;
  /** What Q1–Q6 are worth on this exam's paper. */
  autoMarks: number;
  /** The control room's results. */
  href: string;
}

/** Q7 and Q8 wait for a teacher; everything else is marked on submit. */
const MANUAL_TYPES = new Set(['SHORT', 'CODE']);

export function liveAttendance(input: {
  exams: readonly AttendanceExam[];
  memberIds: readonly string[];
  participants: readonly AttendanceParticipant[];
  attempts: readonly AttendanceAttempt[];
  items: readonly AttendanceItem[];
  limit?: number;
}): LiveAttendanceRow[] {
  const members = new Set(input.memberIds);
  const key = (examId: string, userId: string) => `${examId}\u0000${userId}`;

  const joined = new Set(
    input.participants
      .filter((row) => members.has(row.userId))
      .map((row) => key(row.liveExamId, row.userId)),
  );

  const autoMarks = new Map<string, number>();
  for (const item of input.items) {
    if (MANUAL_TYPES.has(item.type)) continue;
    autoMarks.set(item.paperId, (autoMarks.get(item.paperId) ?? 0) + item.marks);
  }

  // Per exam, each present student once, with their Q1–Q6 score if any.
  const byExam = new Map<string, Map<string, number | null>>();
  for (const attempt of input.attempts) {
    if (!members.has(attempt.userId)) continue;
    if (!joined.has(key(attempt.liveExamId, attempt.userId))) continue;
    const entry = byExam.get(attempt.liveExamId) ?? new Map<string, number | null>();
    const score =
      attempt.status === 'SUBMITTED' && attempt.scoreAuto !== null ? attempt.scoreAuto : null;
    entry.set(attempt.userId, score ?? entry.get(attempt.userId) ?? null);
    byExam.set(attempt.liveExamId, entry);
  }

  const rows = input.exams.map((exam): LiveAttendanceRow => {
    const entry = byExam.get(exam.id);
    const present = entry?.size ?? 0;
    const scores = [...(entry?.values() ?? [])].filter((score): score is number => score !== null);
    return {
      id: exam.id,
      title: exam.title,
      code: exam.code,
      state: exam.state,
      at: exam.startedAt ?? exam.scheduledAt,
      allowed: members.size,
      present,
      absent: members.size - present,
      scored: scores.length,
      averageAuto:
        scores.length > 0 ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
      autoMarks: autoMarks.get(exam.paperId) ?? 0,
      href: `/f/live/${exam.id}#results`,
    };
  });

  // Most recent first; two that started together by title, so the order holds.
  rows.sort((a, b) => b.at.getTime() - a.at.getTime() || a.title.localeCompare(b.title));
  return input.limit === undefined ? rows : rows.slice(0, input.limit);
}
