import {AttemptStatus, type PaperKind, VersionStatus} from '@prisma/client';
import {prisma} from '../prisma';
import {buildChapterMatrix, type ChapterMatrix} from './batch-matrix';
import {liveAttendance, type LiveAttendanceRow} from './live-attendance';

/**
 * Batch analytics (spec §14.3).
 *
 * The questions a teacher asks about a class rather than a student: how the
 * marks are spread, who is at each end, who has stopped turning up, which
 * chapters each student is weak in, who came to the live exams, and what
 * one paper did to everybody.
 *
 * Question health and content-usage correlation are Phase 2 (spec §3.2) and
 * are deliberately absent rather than approximated.
 */

export interface BatchOption {
  id: string;
  name: string;
  students: number;
  /** Scored papers its students have handed in. */
  scored: number;
  /** The newest of those, or null when nobody has a score yet. */
  lastScoredAt: Date | null;
}

export interface DistributionBucket {
  /** "0–9", "10–19"… as a percentage of the paper. */
  label: string;
  count: number;
}

export interface BatchStudentRow {
  userId: string;
  prn: string;
  fullName: string;
  division: string;
  attempts: number;
  average: number | null;
  lastActiveAt: Date | null;
  flags: number;
}

export interface PaperReport {
  paperId: string;
  title: string;
  kind: PaperKind;
  totalMarks: number;
  sat: number;
  average: number | null;
  distribution: DistributionBucket[];
  /** Where a teacher can open this paper, if anywhere: a preview or a control room. */
  href: string | null;
}

export interface BatchAnalytics {
  batch: BatchOption | null;
  students: BatchStudentRow[];
  distribution: DistributionBucket[];
  average: number | null;
  top: BatchStudentRow[];
  bottom: BatchStudentRow[];
  inactive: BatchStudentRow[];
  papers: PaperReport[];
  /** The chapter × student heat-map; null when the course has no chapters. */
  matrix: ChapterMatrix | null;
  /** The batch's started live exams, most recent first, at most LIVE_SHOWN. */
  live: LiveAttendanceRow[];
  /** True when the batch has more started live exams than `live` holds. */
  liveMore: boolean;
}

const BUCKETS = 10;
/** How many live exams the attendance table shows; the rest are on /f/live. */
export const LIVE_SHOWN = 10;
const WEEK_MS = 7 * 24 * 3600 * 1000;

export async function batchOptions(): Promise<BatchOption[]> {
  const [batches, links] = await Promise.all([
    prisma.batch.findMany({
      select: {id: true, name: true, _count: {select: {students: true}}},
    }),
    prisma.batchStudent.findMany({select: {batchId: true, studentId: true}}),
  ]);

  // Each student's scored papers and the newest of them, rolled up per batch.
  const perStudent = await prisma.attempt.groupBy({
    by: ['userId'],
    where: {
      userId: {in: [...new Set(links.map((link) => link.studentId))]},
      status: AttemptStatus.SUBMITTED,
      isPreview: false,
      scoreTotal: {not: null},
    },
    _count: {_all: true},
    _max: {submittedAt: true},
  });
  const byStudent = new Map(perStudent.map((row) => [row.userId, row]));
  const activity = new Map<string, {scored: number; lastScoredAt: Date | null}>();
  for (const link of links) {
    const row = byStudent.get(link.studentId);
    if (!row) continue;
    const entry = activity.get(link.batchId) ?? {scored: 0, lastScoredAt: null};
    entry.scored += row._count._all;
    const at = row._max.submittedAt;
    if (at && (!entry.lastScoredAt || at > entry.lastScoredAt)) entry.lastScoredAt = at;
    activity.set(link.batchId, entry);
  }

  // Biggest first in the picker. By name, the 11th standard's one-student
  // placeholder batch would sort to the top.
  return batches
    .map((batch) => ({
      id: batch.id,
      name: batch.name,
      students: batch._count.students,
      scored: activity.get(batch.id)?.scored ?? 0,
      lastScoredAt: activity.get(batch.id)?.lastScoredAt ?? null,
    }))
    .sort((a, b) => b.students - a.students || a.name.localeCompare(b.name));
}

export async function batchAnalytics(batchId: string): Promise<BatchAnalytics> {
  const batch = await prisma.batch.findUnique({
    where: {id: batchId},
    select: {id: true, name: true, streamId: true, _count: {select: {students: true}}},
  });

  const empty: BatchAnalytics = {
    batch: null,
    students: [],
    distribution: [],
    average: null,
    top: [],
    bottom: [],
    inactive: [],
    papers: [],
    matrix: null,
    live: [],
    liveMore: false,
  };
  if (!batch) return empty;

  const members = await prisma.studentProfile.findMany({
    where: {batches: {some: {batchId}}},
    orderBy: {prn: 'asc'},
    select: {
      userId: true,
      prn: true,
      fullName: true,
      division: true,
      user: {select: {lastLoginAt: true}},
    },
  });
  const ids = members.map((member) => member.userId);
  const option = {
    id: batch.id,
    name: batch.name,
    students: batch._count.students,
    scored: 0,
    lastScoredAt: null,
  };
  if (ids.length === 0) return {...empty, batch: {...option, students: 0}};

  const [attempts, flagRows, chapters, conceptStats, startedExams] = await Promise.all([
    prisma.attempt.findMany({
      where: {
        userId: {in: ids},
        status: AttemptStatus.SUBMITTED,
        isPreview: false,
        scoreTotal: {not: null},
      },
      select: {
        userId: true,
        paperId: true,
        scoreTotal: true,
        paper: {select: {title: true, kind: true, totalMarks: true}},
      },
    }),
    prisma.integrityEvent.groupBy({
      by: ['attemptId'],
      where: {attempt: {userId: {in: ids}}, countsAsWarning: true},
      _count: {_all: true},
    }),
    // The heat-map's columns: the course's chapters in the active syllabus,
    // chosen as the student profile chooses them (lib/analytics/student.ts).
    prisma.chapter.findMany({
      where: {streamId: batch.streamId, version: {status: VersionStatus.ACTIVE}},
      orderBy: {number: 'asc'},
      select: {
        id: true,
        code: true,
        number: true,
        name: true,
        topics: {select: {concepts: {select: {id: true}}}},
      },
    }),
    // Its cells: the per-concept roll-ups kept current on submit. Concepts
    // outside the course are dropped by buildChapterMatrix.
    prisma.conceptStat.findMany({
      where: {userId: {in: ids}},
      select: {userId: true, conceptId: true, attempts: true, correct: true},
    }),
    // Live exams this batch was invited to that have started. One more than
    // is shown, to know whether there are more.
    prisma.liveExam.findMany({
      where: {batchIds: {has: batchId}, startedAt: {not: null}},
      orderBy: {startedAt: 'desc'},
      take: LIVE_SHOWN + 1,
      select: {
        id: true,
        title: true,
        code: true,
        state: true,
        scheduledAt: true,
        startedAt: true,
        paperId: true,
      },
    }),
  ]);

  const shownExams = startedExams.slice(0, LIVE_SHOWN);
  const examIds = shownExams.map((exam) => exam.id);

  // Flags are counted per attempt; roll them up to the student. The live
  // exams' attendance, papers and Q1–Q6 marks come in the same round: three
  // queries for all of them, not three per exam.
  const [attemptOwners, participants, liveAttempts, liveItems] = await Promise.all([
    prisma.attempt.findMany({
      where: {id: {in: flagRows.map((row) => row.attemptId)}},
      select: {id: true, userId: true},
    }),
    prisma.liveParticipant.findMany({
      where: {liveExamId: {in: examIds}, userId: {in: ids}},
      select: {liveExamId: true, userId: true},
    }),
    prisma.attempt.findMany({
      where: {liveExamId: {in: examIds}, userId: {in: ids}, isPreview: false},
      select: {liveExamId: true, userId: true, status: true, scoreAuto: true},
    }),
    prisma.paperItem.findMany({
      where: {paperId: {in: [...new Set(shownExams.map((exam) => exam.paperId))]}},
      select: {paperId: true, question: {select: {type: true, marks: true}}},
    }),
  ]);
  const ownerByAttempt = new Map(attemptOwners.map((row) => [row.id, row.userId]));
  const flagsByUser = new Map<string, number>();
  for (const row of flagRows) {
    const userId = ownerByAttempt.get(row.attemptId);
    if (!userId) continue;
    flagsByUser.set(userId, (flagsByUser.get(userId) ?? 0) + row._count._all);
  }

  // --- Per student --------------------------------------------------------
  const byUser = new Map<string, {marks: number[]; fractions: number[]}>();
  for (const attempt of attempts) {
    const entry = byUser.get(attempt.userId) ?? {marks: [], fractions: []};
    entry.marks.push(attempt.scoreTotal!);
    if (attempt.paper.totalMarks > 0) {
      entry.fractions.push(attempt.scoreTotal! / attempt.paper.totalMarks);
    }
    byUser.set(attempt.userId, entry);
  }

  const students: BatchStudentRow[] = members.map((member) => {
    const entry = byUser.get(member.userId);
    return {
      userId: member.userId,
      prn: member.prn,
      fullName: member.fullName,
      division: member.division,
      attempts: entry?.marks.length ?? 0,
      // A percentage, not raw marks: a class sits papers of different sizes
      // and averaging 61/80 with 14/20 would be meaningless.
      average:
        entry && entry.fractions.length > 0
          ? entry.fractions.reduce((sum, value) => sum + value, 0) / entry.fractions.length
          : null,
      lastActiveAt: member.user.lastLoginAt,
      flags: flagsByUser.get(member.userId) ?? 0,
    };
  });

  const scored = students.filter((student) => student.average !== null);
  const ranked = [...scored].sort((a, b) => b.average! - a.average!);

  const since = Date.now() - WEEK_MS;

  // --- Per paper ----------------------------------------------------------
  const paperGroups = new Map<
    string,
    {title: string; kind: PaperKind; total: number; scores: number[]}
  >();
  for (const attempt of attempts) {
    const group = paperGroups.get(attempt.paperId) ?? {
      title: attempt.paper.title,
      kind: attempt.paper.kind,
      total: attempt.paper.totalMarks,
      scores: [],
    };
    group.scores.push(attempt.scoreTotal!);
    paperGroups.set(attempt.paperId, group);
  }

  const papers: Omit<PaperReport, 'href'>[] = [...paperGroups.entries()]
    .map(([paperId, group]) => ({
      paperId,
      title: group.title,
      kind: group.kind,
      totalMarks: group.total,
      sat: group.scores.length,
      average:
        group.scores.length > 0
          ? group.scores.reduce((sum, score) => sum + score, 0) / group.scores.length
          : null,
      distribution: bucket(
        group.scores.map((score) => (group.total > 0 ? score / group.total : 0)),
      ),
    }))
    // The papers a whole class sat, biggest first: that is what a report is
    // about, not one student's custom mock.
    .sort((a, b) => b.sat - a.sat)
    .slice(0, 8);

  // Where each paper opens for a teacher: a model paper or PYQ's preview, a
  // live exam's control room. A generated mock test has no faculty view.
  const liveExams = await prisma.liveExam.findMany({
    where: {paperId: {in: papers.map((paper) => paper.paperId)}},
    select: {id: true, paperId: true},
  });
  const liveByPaper = new Map(liveExams.map((exam) => [exam.paperId, exam.id]));
  const linked: PaperReport[] = papers.map((paper) => ({
    ...paper,
    href: liveByPaper.has(paper.paperId)
      ? `/f/live/${liveByPaper.get(paper.paperId)}`
      : paper.kind === 'MODEL' || paper.kind === 'PYQ'
        ? `/f/papers/${paper.paperId}`
        : null,
  }));

  return {
    batch: option,
    students,
    distribution: bucket(scored.map((student) => student.average!)),
    average:
      scored.length > 0
        ? scored.reduce((sum, student) => sum + student.average!, 0) / scored.length
        : null,
    top: ranked.slice(0, 10),
    bottom: ranked.slice(-10).reverse(),
    inactive: students.filter(
      (student) => !student.lastActiveAt || student.lastActiveAt.getTime() < since,
    ),
    papers: linked,
    matrix:
      chapters.length > 0
        ? buildChapterMatrix({
            chapters: chapters.map((chapter) => ({
              id: chapter.id,
              code: chapter.code,
              number: chapter.number,
              name: chapter.name,
              conceptIds: chapter.topics.flatMap((topic) =>
                topic.concepts.map((concept) => concept.id),
              ),
            })),
            students: members.map(({userId, prn, fullName}) => ({userId, prn, fullName})),
            stats: conceptStats,
          })
        : null,
    live: liveAttendance({
      exams: shownExams,
      memberIds: ids,
      participants,
      attempts: liveAttempts.flatMap((attempt) =>
        attempt.liveExamId ? [{...attempt, liveExamId: attempt.liveExamId}] : [],
      ),
      items: liveItems.map((item) => ({
        paperId: item.paperId,
        type: item.question.type,
        marks: item.question.marks,
      })),
    }),
    liveMore: startedExams.length > LIVE_SHOWN,
  };
}

/** Ten buckets of ten percent, which is how a spread of marks is normally read. */
function bucket(fractions: readonly number[]): DistributionBucket[] {
  const counts = new Array<number>(BUCKETS).fill(0);
  for (const fraction of fractions) {
    const index = Math.min(BUCKETS - 1, Math.max(0, Math.floor(fraction * BUCKETS)));
    counts[index] = (counts[index] ?? 0) + 1;
  }
  return counts.map((count, index) => ({
    label: `${index * 10}`,
    count,
  }));
}
