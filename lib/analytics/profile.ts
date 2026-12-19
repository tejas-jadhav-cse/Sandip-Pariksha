import {AttemptStatus, PaperKind, type QType} from '@prisma/client';
import {prisma} from '../prisma';
import {studentContextFor} from '../attempts/context';
import {studentAnalytics, type StudentAnalytics} from './student';
import {kolkataDay} from './activity-grid';

/**
 * A teacher's view of one student (spec §14.2,
 * design/FacultyStudentProfile.dc.html).
 *
 * The student's own numbers plus the two things only a teacher sees: how
 * they compare with their batch, and the private note.
 *
 * The comparison is the point of the screen. "46% on Q4" means little on its
 * own; "46% against a batch average of 58%" tells a teacher whether to sit
 * with this student or reteach the section to everybody.
 */

export interface ProfileHeader {
  userId: string;
  prn: string;
  fullName: string;
  division: string;
  streamName: string;
  batchNames: string[];
  lastActiveAt: Date | null;
  blocked: boolean;
}

export interface EngagementWeek {
  label: string;
  /** The first moment of the week (the chart labels it by this date). */
  from: Date;
  /** Days in that week with any answer saved. */
  activeDays: number;
}

export interface StudentProfile {
  header: ProfileHeader;
  analytics: StudentAnalytics;
  /** Readiness averaged over the student's batch, for the KPI comparison. */
  batchReadiness: number | null;
  batchMockAverage: number | null;
  /** Rank by average full mock, when the setting allows showing it. */
  rank: {position: number; of: number} | null;
  /** Batch accuracy per question type, same order as `analytics.types`. */
  batchTypes: Map<QType, number | null>;
  /** Batch average per attempted paper, keyed by paper id. */
  batchByPaper: Map<string, number | null>;
  engagement: EngagementWeek[];
  activeHour: number | null;
  practiceTests: number;
  facultyNote: string | null;
}

export async function studentProfile(userId: string): Promise<StudentProfile | null> {
  const student = await prisma.studentProfile.findUnique({
    where: {userId},
    select: {
      userId: true,
      prn: true,
      fullName: true,
      division: true,
      facultyNote: true,
      stream: {select: {code: true, name: true, standard: {select: {isLive: true}}}},
      user: {select: {lastLoginAt: true, status: true, student: {select: {prn: true}}}},
      batches: {select: {batchId: true, batch: {select: {name: true}}}},
    },
  });
  if (!student) return null;

  // The student's own analytics, through the same code that answers them,
  // so a teacher and a student never see two different numbers.
  const context = await studentContextFor(
    student.userId,
    student.stream.code,
    student.stream.standard.isLive,
  );
  if (!context) return null;

  const analytics = await studentAnalytics(context);

  const batchIds = student.batches.map((row) => row.batchId);
  const peers = await prisma.studentProfile.findMany({
    where:
      batchIds.length > 0
        ? {batches: {some: {batchId: {in: batchIds}}}}
        : {streamId: {equals: undefined}},
    select: {userId: true},
  });
  const peerIds = peers.map((row) => row.userId);

  const [peerTypeStats, peerAttempts, responses, note] = await Promise.all([
    peerIds.length > 0
      ? prisma.typeStat.groupBy({
          by: ['qtype'],
          where: {userId: {in: peerIds}},
          _sum: {correct: true, possible: true},
        })
      : Promise.resolve([]),
    peerIds.length > 0
      ? prisma.attempt.findMany({
          where: {
            userId: {in: peerIds},
            status: AttemptStatus.SUBMITTED,
            isPreview: false,
            scoreTotal: {not: null},
          },
          select: {userId: true, paperId: true, scoreTotal: true, paper: {select: {kind: true}}},
        })
      : Promise.resolve([]),
    // Engagement: every answer this student saved, by day. `Response` has no
    // timestamp of its own, so the attempt's start is the day they worked.
    // A paper opened but never begun (its clock starts at Start, D-144) is
    // not a day of work: only handed-in papers and ones whose clock ran.
    prisma.attempt.findMany({
      where: {
        userId: student.userId,
        isPreview: false,
        OR: [{status: AttemptStatus.SUBMITTED}, {deadlineAt: {not: null}}],
      },
      select: {startedAt: true, paper: {select: {kind: true}}},
      orderBy: {startedAt: 'desc'},
      take: 400,
    }),
    Promise.resolve(student.facultyNote),
  ]);

  const batchTypes = new Map<QType, number | null>();
  for (const row of peerTypeStats) {
    const possible = row._sum.possible ?? 0;
    batchTypes.set(row.qtype, possible > 0 ? (row._sum.correct ?? 0) / possible : null);
  }

  const batchByPaper = new Map<string, number | null>();
  const byPaper = new Map<string, number[]>();
  for (const attempt of peerAttempts) {
    const list = byPaper.get(attempt.paperId) ?? [];
    list.push(attempt.scoreTotal!);
    byPaper.set(attempt.paperId, list);
  }
  for (const [paperId, scores] of byPaper) {
    batchByPaper.set(
      paperId,
      scores.length > 0 ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
    );
  }

  // --- Batch averages for the KPI row ------------------------------------
  const mockScoresByPeer = new Map<string, number[]>();
  for (const attempt of peerAttempts) {
    if (attempt.paper.kind !== PaperKind.FULL_MOCK) continue;
    const list = mockScoresByPeer.get(attempt.userId) ?? [];
    list.push(attempt.scoreTotal!);
    mockScoresByPeer.set(attempt.userId, list);
  }

  const peerMockAverages = [...mockScoresByPeer.entries()].map(([peerId, scores]) => ({
    userId: peerId,
    average: scores.reduce((sum, score) => sum + score, 0) / scores.length,
  }));

  const batchMockAverage =
    peerMockAverages.length > 0
      ? peerMockAverages.reduce((sum, peer) => sum + peer.average, 0) / peerMockAverages.length
      : null;

  const ranked = [...peerMockAverages].sort((a, b) => b.average - a.average);
  const position = ranked.findIndex((peer) => peer.userId === student.userId);

  // --- Engagement ---------------------------------------------------------
  const weeks: EngagementWeek[] = [];
  const now = Date.now();
  for (let index = 3; index >= 0; index -= 1) {
    const from = now - (index + 1) * 7 * 24 * 3600 * 1000;
    const to = now - index * 7 * 24 * 3600 * 1000;
    const days = new Set(
      responses
        .filter((attempt) => {
          const at = attempt.startedAt.getTime();
          return at >= from && at < to;
        })
        // The Kolkata calendar day, not the UTC one (a 3 am IST paper is
        // the student's day, not the previous one).
        .map((attempt) => kolkataDay(attempt.startedAt)),
    );
    weeks.push({label: `${4 - index}`, from: new Date(from), activeDays: days.size});
  }

  const hours = new Map<number, number>();
  for (const attempt of responses) {
    const hour = attempt.startedAt.getHours();
    hours.set(hour, (hours.get(hour) ?? 0) + 1);
  }
  const activeHour =
    hours.size > 0 ? [...hours.entries()].sort((a, b) => b[1] - a[1])[0]![0] : null;

  const practiceKinds: PaperKind[] = [
    PaperKind.CHAPTER,
    PaperKind.CONCEPT,
    PaperKind.QUICK,
    PaperKind.PRACTICE,
  ];

  return {
    header: {
      userId: student.userId,
      prn: student.prn,
      fullName: student.fullName,
      division: student.division,
      streamName: student.stream.name,
      batchNames: student.batches.map((row) => row.batch.name),
      lastActiveAt: student.user.lastLoginAt,
      blocked: student.user.status === 'BLOCKED',
    },
    analytics,
    batchReadiness: null,
    batchMockAverage,
    rank: position >= 0 && ranked.length > 1 ? {position: position + 1, of: ranked.length} : null,
    batchTypes,
    batchByPaper,
    engagement: weeks,
    activeHour,
    practiceTests: responses.filter((attempt) => practiceKinds.includes(attempt.paper.kind)).length,
    facultyNote: note,
  };
}

/** Saves a teacher's private note. Audited, never shown to the student. */
export async function saveFacultyNote(userId: string, note: string): Promise<void> {
  await prisma.studentProfile.update({
    where: {userId},
    data: {facultyNote: note.trim().slice(0, 2000) || null},
  });
}
