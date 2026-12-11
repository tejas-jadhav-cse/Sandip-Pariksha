import {AttemptStatus, LiveState, PubStatus, VersionStatus} from '@prisma/client';
import {CHAPTER_SLOTS, CONCEPT_SLOTS} from '../content/slots';
import {prisma} from '../prisma';
import {chapterBoardMarks, type Blueprint} from '../engine/blueprint';
import {checkingQueue} from '../checking/service';

/**
 * The faculty dashboard's numbers (spec §12.3,
 * design/FacultyDashboard.dc.html).
 *
 * Four tiles, today's live exam, the alerts, the checking queue and content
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
  /** Content slots filled, 0–1. */
  slots: number;
  approvedQuestions: number;
}

export interface AlertRow {
  key: string;
  tone: 'error' | 'warning';
  /** A message key under `faculty.alert`, with its own values. */
  messageKey: string;
  values: Record<string, string | number>;
  href: string;
}

export interface LiveToday {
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
  liveToday: LiveToday | null;
  queue: {paperId: string; title: string; pending: number; batches: string}[];
}

const WEEK_MS = 7 * 24 * 3600 * 1000;

export async function facultyDashboard(): Promise<FacultyDashboard> {
  const since = new Date(Date.now() - WEEK_MS);

  const [streams, students, active, queue, live, unreviewedFlags] = await Promise.all([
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
    prisma.liveExam.findFirst({
      where: {
        state: {in: [LiveState.SCHEDULED, LiveState.LOBBY, LiveState.LIVE, LiveState.PAUSED]},
      },
      orderBy: {scheduledAt: 'asc'},
      select: {
        id: true,
        title: true,
        state: true,
        scheduledAt: true,
        batchIds: true,
        paper: {select: {totalMarks: true, durationMin: true}},
        participants: {select: {status: true}},
      },
    }),
    prisma.integrityEvent.count({where: {reviewed: false, countsAsWarning: true}}),
  ]);

  const coverage = await coverageByChapter(streams);

  const pendingChecks = queue.reduce((sum, paper) => sum + paper.pending, 0);

  // --- Today's live exam --------------------------------------------------
  let liveToday: LiveToday | null = null;
  if (live) {
    const [batches, allowed] = await Promise.all([
      prisma.batch.findMany({where: {id: {in: live.batchIds}}, select: {name: true}}),
      prisma.studentProfile.count({
        where: {batches: {some: {batchId: {in: live.batchIds}}}},
      }),
    ]);

    liveToday = {
      id: live.id,
      title: live.title,
      state: live.state,
      scheduledAt: live.scheduledAt,
      totalMarks: live.paper.totalMarks,
      durationMin: live.paper.durationMin,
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
      href: '/f/students',
    });
  }

  const thin = coverage.filter((row) => row.approvedQuestions < 60);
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
    ? coverage.reduce((sum, row) => sum + row.slots, 0) / coverage.length
    : 0;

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
    liveToday,
    queue: queue.slice(0, 5).map((paper) => ({
      paperId: paper.paperId,
      title: paper.title,
      pending: paper.pending,
      batches: paper.streamName,
    })),
  };
}

/**
 * Slots filled and approved questions, per chapter.
 *
 * "Slots" is the content kinds of spec §7 `ContentSlot`: three per chapter
 * (mind map, notes, practical) and two per concept (explanation, extra
 * reading) since the per-concept mind map was removed (D-106). A chapter with
 * its own files but nothing on its concepts is a small fraction covered,
 * which is the true picture even though the chapter itself looks done.
 *
 * Counted from `CHAPTER_SLOTS` and `CONCEPT_SLOTS` rather than written out.
 * They were written out, as 2 and 3, and the 2 was wrong: there have always
 * been three chapter slots, so every chapter's coverage read higher than it
 * was. A number that has to be kept in step with a list is a number that
 * will not be.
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
          _count: {select: {content: {where: {status: PubStatus.PUBLISHED}}}},
          topics: {
            select: {
              concepts: {
                select: {
                  id: true,
                  _count: {
                    select: {
                      content: {where: {status: PubStatus.PUBLISHED}},
                      questions: {where: {status: PubStatus.PUBLISHED}},
                    },
                  },
                },
              },
            },
          },
        },
      }),
    ]);

    const blueprint = (blueprintRow?.data ?? null) as Blueprint | null;

    for (const chapter of chapters) {
      const concepts = chapter.topics.flatMap((topic) => topic.concepts);

      const possible = CHAPTER_SLOTS.length + concepts.length * CONCEPT_SLOTS.length;
      const filled =
        Math.min(chapter._count.content, CHAPTER_SLOTS.length) +
        concepts.reduce(
          (sum, concept) => sum + Math.min(concept._count.content, CONCEPT_SLOTS.length),
          0,
        );

      rows.push({
        code: chapter.code,
        name: `${chapter.number} ${chapter.name}`,
        streamCode: stream.code,
        streamName: stream.name,
        boardMarks: blueprint ? chapterBoardMarks(blueprint, chapter.code) : 0,
        slots: possible > 0 ? filled / possible : 0,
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
