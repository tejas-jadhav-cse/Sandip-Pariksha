import {LiveState, PaperKind, PubStatus, Role, UserStatus, VersionStatus} from '@prisma/client';
import {prisma} from '../prisma';
import {AUDIT} from '../audit';
import {readBackupStatus} from '../backup-status';
import {bankCoverage, type BankQuestion} from '../engine/paper';
import type {Blueprint} from '../engine/blueprint';
import type {CourseFacts, ReadinessFacts, SubjectFacts} from './evaluate';
import {readLoadTest} from './load-test';

/**
 * Reads everything Launch readiness judges (Phase 2 §G6, D-139).
 *
 * A handful of grouped queries per live course, not one per chapter or
 * student: the page is opened often in the weeks before launch.
 *
 * The load test's own accounts (LOADVU…, LOADFAC-01) and exam (qqq-test-run)
 * are left out of every count: they exist only while a test runs.
 */

const LOAD_PRN_PREFIX = 'LOADVU';
const LOAD_FACULTY = 'LOADFAC-01';
const LOAD_EXAM_CODE = 'qqq-test-run';

export async function gatherReadiness(): Promise<ReadinessFacts> {
  const streams = await prisma.stream.findMany({
    where: {standard: {isLive: true}},
    orderBy: [{standard: {number: 'asc'}}, {order: 'asc'}, {name: 'asc'}],
    select: {
      id: true,
      name: true,
      standardId: true,
      standard: {select: {number: true, name: true}},
      subjects: {
        where: {archived: false},
        orderBy: [{order: 'asc'}, {name: 'asc'}],
        select: {id: true, name: true},
      },
    },
  });

  const printed = await printedPrns();

  const courses: CourseFacts[] = [];
  for (const stream of streams) {
    const version = await prisma.syllabusVersion.findFirst({
      where: {standardId: stream.standardId, status: VersionStatus.ACTIVE},
      select: {id: true},
    });
    const subjects: SubjectFacts[] = [];
    for (const subject of stream.subjects) {
      subjects.push(await subjectFacts(subject, version?.id ?? null));
    }
    courses.push({
      courseId: stream.id,
      label: `${stream.standard.name || `${stream.standard.number}th`} ${stream.name}`,
      subjects,
      papers: await paperCounts(stream.id),
      divisions: await divisionCounts(stream.id, printed),
    });
  }

  const [activeFaculty, superAdmins, rehearsals, backup, loadTest] = await Promise.all([
    prisma.user.count({
      where: {
        role: Role.FACULTY,
        status: UserStatus.ACTIVE,
        deletedAt: null,
        loginId: {not: LOAD_FACULTY},
      },
    }),
    prisma.user.findMany({
      where: {role: Role.SUPER_ADMIN, status: UserStatus.ACTIVE, deletedAt: null},
      select: {totpSecret: true},
    }),
    prisma.liveExam.findMany({
      where: {
        state: LiveState.ENDED,
        code: {not: LOAD_EXAM_CODE},
        attempts: {some: {status: 'SUBMITTED', isPreview: false}},
      },
      select: {endedAt: true},
      orderBy: {endedAt: 'desc'},
    }),
    readBackupStatus(),
    readLoadTest(),
  ]);

  return {
    courses,
    activeFaculty,
    superAdmins: {
      total: superAdmins.length,
      withTotp: superAdmins.filter((admin) => Boolean(admin.totpSecret)).length,
    },
    rehearsals: {
      completed: rehearsals.length,
      lastAt: rehearsals[0]?.endedAt?.toISOString() ?? null,
    },
    backup: {
      ok: backup.ok,
      state: backup.state,
      ageHours: backup.ageHours,
      verifyOk: backup.lastVerify ? backup.lastVerify.ok : null,
      verifyAt: backup.lastVerify?.at ?? null,
    },
    loadTest,
  };
}

async function subjectFacts(
  subject: {id: string; name: string},
  versionId: string | null,
): Promise<SubjectFacts> {
  const [chapters, blueprintRow, roadmaps] = await Promise.all([
    versionId
      ? prisma.chapter.findMany({
          where: {versionId, subjectId: subject.id},
          orderBy: {number: 'asc'},
          select: {id: true, code: true, number: true, name: true},
        })
      : Promise.resolve([]),
    versionId
      ? prisma.blueprint.findFirst({where: {versionId, subjectId: subject.id}, select: {data: true}})
      : Promise.resolve(null),
    prisma.roadmapAsset.findMany({
      where: {subjectId: subject.id},
      select: {chapterId: true, status: true},
    }),
  ]);

  const blueprint = blueprintRow ? (blueprintRow.data as unknown as Blueprint) : null;
  let coverage: SubjectFacts['coverage'] = null;
  if (blueprint && versionId) {
    // The pool a generated full mock draws from (lib/attempts/context.ts
    // loadBank): published, offered for practice, this version and subject.
    const questions = await prisma.question.findMany({
      where: {
        status: PubStatus.PUBLISHED,
        inPractice: true,
        concept: {versionId, topic: {chapter: {subjectId: subject.id}}},
      },
      select: {
        id: true,
        type: true,
        codeLanguage: true,
        marks: true,
        conceptId: true,
        concept: {select: {topic: {select: {chapter: {select: {code: true}}}}}},
      },
    });
    const bank: BankQuestion[] = questions.map((question) => ({
      id: question.id,
      chapterCode: question.concept.topic.chapter.code,
      conceptId: question.conceptId,
      type: question.type,
      codeLanguage: question.codeLanguage,
      marks: question.marks,
      seenCount: 0,
    }));
    coverage = bankCoverage(blueprint, bank);
  }

  return {
    subjectId: subject.id,
    subjectName: subject.name,
    chapters,
    hasBlueprint: Boolean(blueprint),
    completeRoadmap: roadmaps.find((row) => row.chapterId === null)?.status ?? null,
    chapterRoadmaps: Object.fromEntries(
      roadmaps.filter((row) => row.chapterId !== null).map((row) => [row.chapterId!, row.status]),
    ),
    coverage,
  };
}

async function paperCounts(streamId: string): Promise<CourseFacts['papers']> {
  const rows = await prisma.paper.groupBy({
    by: ['kind', 'status'],
    where: {streamId, forUserId: null, kind: {in: [PaperKind.MODEL, PaperKind.PYQ]}},
    _count: {_all: true},
  });
  const count = (kind: PaperKind, statuses: PubStatus[]) =>
    rows
      .filter((row) => row.kind === kind && statuses.includes(row.status))
      .reduce((sum, row) => sum + row._count._all, 0);
  return {
    modelPublished: count(PaperKind.MODEL, [PubStatus.PUBLISHED]),
    pyqPublished: count(PaperKind.PYQ, [PubStatus.PUBLISHED]),
    pyqUnpublished: count(PaperKind.PYQ, [PubStatus.DRAFT, PubStatus.IN_REVIEW]),
  };
}

/**
 * Students per division, and how many of them have their credentials: a
 * login slip printed for them (the PRNs in the slip audit rows), or a
 * sign-in already — which they could not have made without one.
 */
async function divisionCounts(
  streamId: string,
  printed: ReadonlySet<string>,
): Promise<CourseFacts['divisions']> {
  const students = await prisma.studentProfile.findMany({
    where: {
      streamId,
      prn: {not: {startsWith: LOAD_PRN_PREFIX}},
      user: {deletedAt: null},
    },
    select: {prn: true, division: true, user: {select: {lastLoginAt: true}}},
  });
  const byDivision = new Map<string, {students: number; ready: number}>();
  for (const student of students) {
    const row = byDivision.get(student.division) ?? {students: 0, ready: 0};
    row.students += 1;
    if (student.user.lastLoginAt || printed.has(student.prn)) row.ready += 1;
    byDivision.set(student.division, row);
  }
  return [...byDivision]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([division, counts]) => ({division, ...counts}));
}

/** PRNs a login slip or credential list has been printed for (since G6). */
async function printedPrns(): Promise<Set<string>> {
  const rows = await prisma.auditLog.findMany({
    where: {action: AUDIT.slipsPrinted},
    select: {after: true},
  });
  const prns = new Set<string>();
  for (const row of rows) {
    const list = (row.after as {prns?: unknown} | null)?.prns;
    if (Array.isArray(list)) for (const prn of list) if (typeof prn === 'string') prns.add(prn);
  }
  return prns;
}
