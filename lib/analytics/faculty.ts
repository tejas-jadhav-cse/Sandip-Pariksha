import {AttemptStatus, LiveState, PubStatus, VersionStatus} from '@prisma/client';
import {READABLE} from '../roadmaps/readable';
import {prisma} from '../prisma';
import {chapterBoardMarks, type Blueprint} from '../engine/blueprint';
import {checkingQueue, questionsToCheck} from '../checking/service';
import {liveDuration} from '../live/service';
import {pickLiveCard, type LiveCardKind} from './live-card';

/**
 * The faculty dashboard's numbers (spec §12.3,
 * design/FacultyDashboard.dc.html).
 *
 * Four tiles, today's live exam, the alerts, the checking queue and roadmap
 * coverage. The alerts are the point of the page: a teacher opens this to
 * find out what needs them today, and everything else is context for that.
 *
 * Counted across both streams, because a faculty member manages every
 * student by default (spec §1).
 */

export interface CoverageRow {
  code: string;
  name: string;
  streamCode: string;
  streamName: string;
  boardMarks: number;
  /** The chapter has a roadmap students can read (D-123). */
  hasRoadmap: boolean;
  approvedQuestions: number;
}

/** Spec §12.3: a chapter with fewer approved questions than this is called out. */
export const THIN_BANK = 60;

export interface AlertRow {
  key: string;
  tone: 'error' | 'warning';
  /** A message key under `faculty.alert`, with its own values. */
  messageKey: string;
  values: Record<string, string | number>;
  href: string;
}

export interface LiveCard {
  /** What the card is showing: see `pickLiveCard`. */
  kind: LiveCardKind;
  id: string;
  title: string;
  state: LiveState;
  scheduledAt: Date;
  totalMarks: number;
  durationMin: number | null;
  batchNames: string[];
  present: number;
  allowed: number;
}

export interface FacultyDashboard {
  students: number;
  byStream: {code: string; name: string; count: number}[];
  activeThisWeek: number;
  pendingChecks: number;
  pendingPapers: number;
  coveragePercent: number;
  coverage: CoverageRow[];
  alerts: AlertRow[];
  liveCard: LiveCard | null;
  queue: QueueRow[];
}

export interface QueueRow {
  paperId: string;
  title: string;
  streamName: string;
  pending: number;
  /** Students whose attempt at this paper is waiting. */
  students: number;
  lastSubmittedAt: Date | null;
  /** The paper's first question with answers left, as the by-paper queue links it. */
  href: string;
}

const WEEK_MS = 7 * 24 * 3600 * 1000;

export async function facultyDashboard(): Promise<FacultyDashboard> {
  const since = new Date(Date.now() - WEEK_MS);

  const [streams, students, active, queue, openExams, unreviewedFlags] = await Promise.all([
    prisma.stream.findMany({
      where: {standard: {isLive: true}},
      select: {
        id: true,
        code: true,
        name: true,
        standardId: true,
        _count: {select: {students: true}},
      },
    }),
    prisma.studentProfile.count(),
    prisma.user.count({where: {role: 'STUDENT', lastLoginAt: {gte: since}}}),
    checkingQueue(),
    prisma.liveExam.findMany({
      where: {
        state: {in: [LiveState.SCHEDULED, LiveState.LOBBY, LiveState.LIVE, LiveState.PAUSED]},
      },
      orderBy: {scheduledAt: 'asc'},
      select: {id: true, state: true, scheduledAt: true},
    }),
    prisma.integrityEvent.count({where: {reviewed: false, countsAsWarning: true}}),
  ]);

  const coverage = await coverageByChapter(streams);

  const pendingChecks = queue.reduce((sum, paper) => sum + paper.pending, 0);

  // --- The live exam card -------------------------------------------------
  //
  // What is actually happening (pickLiveCard), not simply the first open
  // exam by schedule: a lobby left open last week is not today's exam.
  const picked = pickLiveCard(openExams);
  const live = picked
    ? await prisma.liveExam.findUnique({
        where: {id: picked.exam.id},
        select: {
          id: true,
          title: true,
          state: true,
          scheduledAt: true,
          batchIds: true,
          rules: true,
          paper: {select: {totalMarks: true, durationMin: true}},
          participants: {select: {status: true}},
        },
      })
    : null;

  let liveCard: LiveCard | null = null;
  if (picked && live) {
    const [batches, allowed] = await Promise.all([
      prisma.batch.findMany({where: {id: {in: live.batchIds}}, select: {name: true}}),
      prisma.studentProfile.count({
        where: {batches: {some: {batchId: {in: live.batchIds}}}},
      }),
    ]);

    liveCard = {
      kind: picked.kind,
      id: live.id,
      title: live.title,
      state: live.state,
      scheduledAt: live.scheduledAt,
      totalMarks: live.paper.totalMarks,
      // The exam's own duration (D-143), not the shared paper's.
      durationMin: liveDuration(live.rules, live.paper.durationMin),
      batchNames: batches.map((batch) => batch.name),
      present: live.participants.filter((row) => row.status !== 'REMOVED').length,
      allowed,
    };
  }

  // --- Alerts -------------------------------------------------------------
  //
  // Only things a teacher can act on today, each a link to where they would
  // act. A dashboard that lists conditions without destinations is a to-do
  // list somebody else has to translate.
  const alerts: AlertRow[] = [];

  if (unreviewedFlags > 0) {
    alerts.push({
      key: 'flags',
      tone: 'error',
      messageKey: 'flags',
      values: {count: unreviewedFlags},
      href: '/f/flags',
    });
  }

  const inactive = await prisma.studentProfile.count({
    where: {user: {OR: [{lastLoginAt: null}, {lastLoginAt: {lt: since}}], status: 'ACTIVE'}},
  });
  if (inactive > 0) {
    alerts.push({
      key: 'inactive',
      tone: 'warning',
      messageKey: 'inactive',
      values: {count: inactive},
      href: '/f/students?status=inactive',
    });
  }

  const thin = coverage.filter((row) => row.approvedQuestions < THIN_BANK);
  if (thin.length > 0) {
    alerts.push({
      key: 'thin',
      tone: 'warning',
      messageKey: 'thinBank',
      values: {chapter: thin[0]!.name, count: thin[0]!.approvedQuestions},
      href: '/f/questions',
    });
  }

  if (pendingChecks > 0) {
    alerts.push({
      key: 'checks',
      tone: 'warning',
      messageKey: 'pendingChecks',
      values: {count: pendingChecks},
      href: '/f/checking',
    });
  }

  const slotsFilled = coverage.length
    ? coverage.filter((row) => row.hasRoadmap).length / coverage.length
    : 0;

  // Each queue row opens that paper's checking view on its first question
  // with answers left — the link the by-paper queue gives the same question.
  const queueRows: QueueRow[] = await Promise.all(
    queue.slice(0, 5).map(async (paper) => {
      const questions = await questionsToCheck(paper.paperId);
      const first =
        questions.find((question) => question.remaining > 0) ??
        questions.find((question) => question.total > 0);
      return {
        paperId: paper.paperId,
        title: paper.title,
        streamName: paper.streamName,
        pending: paper.pending,
        students: paper.students,
        lastSubmittedAt: paper.lastSubmittedAt,
        href: first ? `/f/checking/${paper.paperId}/${first.questionId}` : '/f/checking?view=paper',
      };
    }),
  );

  return {
    students,
    byStream: streams.map((stream) => ({
      code: stream.code,
      name: stream.name,
      count: stream._count.students,
    })),
    activeThisWeek: active,
    pendingChecks,
    pendingPapers: queue.length,
    coveragePercent: Math.round(slotsFilled * 100),
    coverage,
    alerts,
    liveCard,
    queue: queueRows,
  };
}

/**
 * A readable roadmap and approved questions, per chapter.
 *
 * The roadmap is the only study material faculty upload (D-123), so a
 * chapter is covered when its roadmap is up — not when a set of PDF slots is
 * filled, which is what this counted before.
 */
async function coverageByChapter(
  streams: readonly {id: string; code: string; name: string; standardId: string}[],
): Promise<CoverageRow[]> {
  if (streams.length === 0) return [];

  const versions = await prisma.syllabusVersion.findMany({
    where: {
      standardId: {in: [...new Set(streams.map((stream) => stream.standardId))]},
      status: VersionStatus.ACTIVE,
    },
    select: {id: true, standardId: true},
  });
  const versionByStandard = new Map(versions.map((row) => [row.standardId, row.id]));

  const rows: CoverageRow[] = [];

  for (const stream of streams) {
    const versionId = versionByStandard.get(stream.standardId);
    if (!versionId) continue;

    const [blueprintRow, chapters] = await Promise.all([
      // Via the course's subject, which is where the blueprint lives now.
      prisma.blueprint.findFirst({
        where: {versionId, subject: {courseId: stream.id}},
        select: {data: true},
      }),
      prisma.chapter.findMany({
        where: {versionId, streamId: stream.id},
        orderBy: {number: 'asc'},
        select: {
          id: true,
          code: true,
          number: true,
          name: true,
          topics: {
            select: {
              concepts: {
                select: {
                  id: true,
                  _count: {
                    select: {questions: {where: {status: PubStatus.PUBLISHED}}},
                  },
                },
              },
            },
          },
        },
      }),
    ]);

    const blueprint = (blueprintRow?.data ?? null) as Blueprint | null;
    const withRoadmap = new Set(
      (
        await prisma.roadmapAsset.findMany({
          where: {chapterId: {in: chapters.map((chapter) => chapter.id)}, ...READABLE},
          select: {chapterId: true},
        })
      ).map((row) => row.chapterId),
    );

    for (const chapter of chapters) {
      const concepts = chapter.topics.flatMap((topic) => topic.concepts);

      rows.push({
        code: chapter.code,
        name: `${chapter.number} ${chapter.name}`,
        streamCode: stream.code,
        streamName: stream.name,
        boardMarks: blueprint ? chapterBoardMarks(blueprint, chapter.code) : 0,
        hasRoadmap: withRoadmap.has(chapter.id),
        approvedQuestions: concepts.reduce((sum, concept) => sum + concept._count.questions, 0),
      });
    }
  }

  return rows;
}

/** Papers a teacher still owes marks on, for the dashboard's queue table. */
export async function pendingAttemptCount(): Promise<number> {
  return prisma.attempt.count({
    where: {status: AttemptStatus.SUBMITTED, manualPending: true, isPreview: false},
  });
}
