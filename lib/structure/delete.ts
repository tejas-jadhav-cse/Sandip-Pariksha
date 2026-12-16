import {AttemptStatus, Prisma, Role} from '@prisma/client';
import {AUDIT, audit} from '../audit';
import type {CurrentUser} from '../auth/current-user';
import type {Blueprint} from '../engine/blueprint';
import {logger} from '../logger';
import {prisma} from '../prisma';
import {deleteObject, listKeys} from '../s3';
import {questionImageKey} from '../questions/service';

/**
 * Deleting a Class, Course, Subject or Chapter, with everything under it
 * (D-124).
 *
 * Three rules, in this order:
 *
 *  1. **Who.** The super admin may delete anything below a school. Faculty
 *     may delete only what they created, in their own school. A School is
 *     never deleted from here.
 *  2. **What it would take with it.** Computed once, shown in the dialog,
 *     and deleted in one transaction: the children down the tree, their
 *     roadmaps, concepts and questions, the papers and test series that
 *     belong only to it, blueprint entries and practice summaries. Stored
 *     files go after the commit — a file left behind is rubbish, a row
 *     pointing at a deleted file is a broken page.
 *  3. **What it may not take.** Enrolled students, and anybody's results:
 *     a submitted or in-progress paper, a live exam. Those block, and the
 *     dialog says where to go instead. So does a faculty-built paper that
 *     also uses questions from elsewhere, which this would leave with holes.
 */

export type DeleteLevel = 'class' | 'course' | 'subject' | 'chapter';

export interface DeleteCounts {
  courses: number;
  subjects: number;
  chapters: number;
  concepts: number;
  questions: number;
  roadmaps: number;
  papers: number;
  testSeries: number;
  practiceSessions: number;
  batches: number;
}

export interface DeleteBlockers {
  students: number;
  submittedPapers: number;
  papersInProgress: number;
  liveExams: number;
  sharedPapers: number;
}

export interface DeleteImpact {
  level: DeleteLevel;
  id: string;
  /** "12th Science": the dialog's title, and what is typed to confirm. */
  label: string;
  /** The course a "students" blocker points at, for its link. */
  courseId: string | null;
  counts: DeleteCounts;
  blockers: DeleteBlockers;
  isBlocked: boolean;
}

export type DeleteRefusal =
  | {ok: false; reason: 'gone'}
  | {ok: false; reason: 'forbidden'}
  | {ok: false; reason: 'blocked'; impact: DeleteImpact}
  | {ok: false; reason: 'confirm'};

export type DeleteOutcome = {ok: true; impact: DeleteImpact} | DeleteRefusal;

interface Node {
  label: string;
  createdById: string | null;
  schoolId: string | null;
  courseId: string | null;
}

/** The node's name, owner and school, or null when it is gone. */
async function readNode(level: DeleteLevel, id: string): Promise<Node | null> {
  if (level === 'class') {
    const row = await prisma.standard.findUnique({
      where: {id},
      select: {name: true, number: true, createdById: true, schoolId: true},
    });
    return row
      ? {
          label: row.name || `${row.number}th`,
          createdById: row.createdById,
          schoolId: row.schoolId,
          courseId: null,
        }
      : null;
  }
  if (level === 'course') {
    const row = await prisma.stream.findUnique({
      where: {id},
      select: {
        name: true,
        createdById: true,
        standard: {select: {name: true, number: true, schoolId: true}},
      },
    });
    return row
      ? {
          label: `${row.standard.name || `${row.standard.number}th`} ${row.name}`,
          createdById: row.createdById,
          schoolId: row.standard.schoolId,
          courseId: id,
        }
      : null;
  }
  if (level === 'subject') {
    const row = await prisma.subject.findUnique({
      where: {id},
      select: {
        name: true,
        createdById: true,
        courseId: true,
        course: {select: {standard: {select: {schoolId: true}}}},
      },
    });
    return row
      ? {
          label: row.name,
          createdById: row.createdById,
          schoolId: row.course.standard.schoolId,
          courseId: row.courseId,
        }
      : null;
  }
  const row = await prisma.chapter.findUnique({
    where: {id},
    select: {
      name: true,
      createdById: true,
      streamId: true,
      stream: {select: {standard: {select: {schoolId: true}}}},
    },
  });
  return row
    ? {
        label: row.name,
        createdById: row.createdById,
        schoolId: row.stream.standard.schoolId,
        courseId: row.streamId,
      }
    : null;
}

/** A teacher's school: their own, else the first one (D-124). */
async function schoolOf(actor: CurrentUser): Promise<string | null> {
  const profile = await prisma.facultyProfile.findUnique({
    where: {userId: actor.id},
    select: {schoolId: true},
  });
  if (profile?.schoolId) return profile.schoolId;
  const first = await prisma.school.findFirst({
    orderBy: [{order: 'asc'}, {name: 'asc'}],
    select: {id: true},
  });
  return first?.id ?? null;
}

/** Whether this person may delete this node at all, before what it holds. */
export async function mayDelete(actor: CurrentUser, node: Node): Promise<boolean> {
  if (actor.role === Role.SUPER_ADMIN) return true;
  if (actor.role !== Role.FACULTY) return false;
  if (!node.createdById || node.createdById !== actor.id) return false;
  const school = await schoolOf(actor);
  return school !== null && (node.schoolId ?? school) === school;
}

interface Scope {
  courseIds: string[];
  subjectIds: string[];
  chapterIds: string[];
  conceptIds: string[];
  questionIds: string[];
  roadmapIds: string[];
  versionIds: string[];
}

async function scopeOf(level: DeleteLevel, id: string): Promise<Scope> {
  const courseIds =
    level === 'class'
      ? (await prisma.stream.findMany({where: {standardId: id}, select: {id: true}})).map(
          (row) => row.id,
        )
      : level === 'course'
        ? [id]
        : [];

  const subjectIds =
    level === 'subject'
      ? [id]
      : level === 'chapter'
        ? []
        : (
            await prisma.subject.findMany({
              where: {courseId: {in: courseIds}},
              select: {id: true},
            })
          ).map((row) => row.id);

  const chapterIds =
    level === 'chapter'
      ? [id]
      : (
          await prisma.chapter.findMany({
            where: {
              OR: [{subjectId: {in: subjectIds}}, {streamId: {in: courseIds}}],
            },
            select: {id: true},
          })
        ).map((row) => row.id);

  const conceptIds = (
    await prisma.concept.findMany({
      where: {topic: {chapterId: {in: chapterIds}}},
      select: {id: true},
    })
  ).map((row) => row.id);

  const questionIds = (
    await prisma.question.findMany({where: {conceptId: {in: conceptIds}}, select: {id: true}})
  ).map((row) => row.id);

  const roadmapIds = (
    await prisma.roadmapAsset.findMany({
      where:
        level === 'chapter'
          ? {chapterId: {in: chapterIds}}
          : {OR: [{subjectId: {in: subjectIds}}, {chapterId: {in: chapterIds}}]},
      select: {id: true},
    })
  ).map((row) => row.id);

  const versionIds =
    level === 'class'
      ? (await prisma.syllabusVersion.findMany({where: {standardId: id}, select: {id: true}})).map(
          (row) => row.id,
        )
      : [];

  return {courseIds, subjectIds, chapterIds, conceptIds, questionIds, roadmapIds, versionIds};
}

interface PaperPlan {
  /** Deleted with the node. */
  deleteIds: string[];
  /** Faculty-built papers that also use questions from elsewhere: block. */
  sharedIds: string[];
}

/**
 * The papers this node's deletion touches.
 *
 * A course's own papers belong to it. Below that, a paper belongs to the node
 * when every question in it does. A generated paper (one student's mock) that
 * nobody has sat is disposable either way; a faculty-built paper that mixes in
 * other chapters' questions is the teacher's work, and blocks.
 */
async function planPapers(scope: Scope): Promise<PaperPlan> {
  const questionSet = new Set(scope.questionIds);

  const byCourse = (
    await prisma.paper.findMany({
      where: {streamId: {in: scope.courseIds}},
      select: {id: true},
    })
  ).map((row) => row.id);

  const viaRows = scope.questionIds.length
    ? (
        await prisma.paperItem.findMany({
          where: {questionId: {in: scope.questionIds}},
          select: {paperId: true},
          distinct: ['paperId'],
        })
      ).map((row) => row.paperId)
    : [];

  const viaList = scope.questionIds.length
    ? (
        await prisma.$queryRaw<{id: string}[]>(Prisma.sql`
          SELECT p.id FROM "Paper" p
          WHERE p."itemList" IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM jsonb_array_elements(p."itemList") AS e
              WHERE e->>'q' = ANY(${scope.questionIds}::text[])
            )`)
      ).map((row) => row.id)
    : [];

  const courseSet = new Set(byCourse);
  const candidates = [...new Set([...viaRows, ...viaList])].filter((id) => !courseSet.has(id));

  const papers = candidates.length
    ? await prisma.paper.findMany({
        where: {id: {in: candidates}},
        select: {
          id: true,
          forUserId: true,
          itemList: true,
          items: {select: {questionId: true}},
        },
      })
    : [];

  const deleteIds = [...byCourse];
  const sharedIds: string[] = [];
  for (const paper of papers) {
    const listed = Array.isArray(paper.itemList)
      ? (paper.itemList as {q: string}[]).map((item) => item.q)
      : paper.items.map((item) => item.questionId);
    const onlyOurs = listed.every((questionId) => questionSet.has(questionId));
    if (onlyOurs || paper.forUserId) deleteIds.push(paper.id);
    else sharedIds.push(paper.id);
  }

  return {deleteIds, sharedIds};
}

function practiceWhere(level: DeleteLevel, scope: Scope): Prisma.PracticeSessionWhereInput {
  if (level === 'class' || level === 'course') return {streamId: {in: scope.courseIds}};
  if (level === 'subject') return {subjectId: {in: scope.subjectIds}};
  return {
    OR: [{chapterId: {in: scope.chapterIds}}, {conceptId: {in: scope.conceptIds}}],
  };
}

async function seriesToDelete(scope: Scope, paperIds: readonly string[]): Promise<string[]> {
  const series = await prisma.testSeries.findMany({
    where: {
      OR: [{streamId: {in: scope.courseIds}}, {items: {some: {paperId: {in: [...paperIds]}}}}],
    },
    select: {id: true, streamId: true, items: {select: {paperId: true}}},
  });
  const going = new Set(paperIds);
  return series
    .filter(
      (row) =>
        scope.courseIds.includes(row.streamId) ||
        row.items.every((item) => going.has(item.paperId)),
    )
    .map((row) => row.id);
}

/** Everything the dialog shows, computed from the database as it is now. */
async function measure(
  level: DeleteLevel,
  id: string,
  node: Node,
): Promise<{impact: DeleteImpact; scope: Scope; papers: PaperPlan; seriesIds: string[]}> {
  const scope = await scopeOf(level, id);
  const papers = await planPapers(scope);
  const seriesIds = await seriesToDelete(scope, papers.deleteIds);

  const [students, submitted, inProgress, liveExams, practiceSessions, batches] = await Promise.all(
    [
      scope.courseIds.length
        ? prisma.studentProfile.count({
            where: {streamId: {in: scope.courseIds}, user: {deletedAt: null}},
          })
        : Promise.resolve(0),
      prisma.attempt.count({
        where: {
          paperId: {in: papers.deleteIds},
          isPreview: false,
          status: AttemptStatus.SUBMITTED,
        },
      }),
      prisma.attempt.count({
        where: {
          paperId: {in: papers.deleteIds},
          isPreview: false,
          status: AttemptStatus.IN_PROGRESS,
        },
      }),
      prisma.liveExam.count({where: {paperId: {in: [...papers.deleteIds, ...papers.sharedIds]}}}),
      prisma.practiceSession.count({where: practiceWhere(level, scope)}),
      prisma.batch.count({where: {streamId: {in: scope.courseIds}}}),
    ],
  );

  const blockers: DeleteBlockers = {
    students,
    submittedPapers: submitted,
    papersInProgress: inProgress,
    liveExams,
    sharedPapers: papers.sharedIds.length,
  };

  return {
    scope,
    papers,
    seriesIds,
    impact: {
      level,
      id,
      label: node.label,
      courseId: node.courseId,
      counts: {
        courses: level === 'class' ? scope.courseIds.length : 0,
        subjects: level === 'class' || level === 'course' ? scope.subjectIds.length : 0,
        chapters: level === 'chapter' ? 0 : scope.chapterIds.length,
        concepts: scope.conceptIds.length,
        questions: scope.questionIds.length,
        roadmaps: scope.roadmapIds.length,
        papers: papers.deleteIds.length,
        testSeries: seriesIds.length,
        practiceSessions,
        batches,
      },
      blockers,
      isBlocked: Object.values(blockers).some((count) => count > 0),
    },
  };
}

/** What deleting this would do, for the confirmation dialog. */
export async function deleteImpact(
  actor: CurrentUser,
  level: DeleteLevel,
  id: string,
): Promise<DeleteImpact | DeleteRefusal> {
  const node = await readNode(level, id);
  if (!node) return {ok: false, reason: 'gone'};
  if (!(await mayDelete(actor, node))) return {ok: false, reason: 'forbidden'};
  return (await measure(level, id, node)).impact;
}

/**
 * Deletes the node and everything under it, in one transaction.
 *
 * `confirmLabel` is what the teacher typed; it must be the node's name,
 * checked here as well as in the dialog, so a stray request cannot delete a
 * course by id alone.
 */
export async function deleteStructureItem(
  actor: CurrentUser,
  level: DeleteLevel,
  id: string,
  confirmLabel: string,
): Promise<DeleteOutcome> {
  const node = await readNode(level, id);
  if (!node) return {ok: false, reason: 'gone'};
  if (!(await mayDelete(actor, node))) return {ok: false, reason: 'forbidden'};
  if (confirmLabel.trim() !== node.label) return {ok: false, reason: 'confirm'};

  const {impact, scope, papers, seriesIds} = await measure(level, id, node);
  if (impact.isBlocked) return {ok: false, reason: 'blocked', impact};

  // Stored files, read before the rows that name them are gone.
  const imageKeys = (
    await prisma.question.findMany({
      where: {id: {in: scope.questionIds}, body: {contains: '!['}},
      select: {id: true, body: true},
    })
  ).flatMap((question) =>
    [...question.body.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)]
      .map((match) => match[1])
      .filter((name): name is string => Boolean(name))
      .map((name) => questionImageKey(question.id, name)),
  );

  await prisma.$transaction(
    async (tx) => {
      // Faculty previews are the only attempts left on these papers; real
      // ones blocked above. Responses and events go with them.
      await tx.attempt.deleteMany({where: {paperId: {in: papers.deleteIds}}});
      await tx.testSeriesItem.deleteMany({where: {paperId: {in: papers.deleteIds}}});
      await tx.testSeries.deleteMany({where: {id: {in: seriesIds}}});
      await tx.paper.deleteMany({where: {id: {in: papers.deleteIds}}});
      await tx.practiceSession.deleteMany({where: practiceWhere(level, scope)});
      await tx.roadmapAsset.deleteMany({where: {id: {in: scope.roadmapIds}}});
      await tx.question.deleteMany({where: {id: {in: scope.questionIds}}});
      await tx.concept.deleteMany({where: {id: {in: scope.conceptIds}}});
      await tx.topic.deleteMany({where: {chapterId: {in: scope.chapterIds}}});

      if (level === 'chapter') {
        await dropFromBlueprints(tx, id);
      }
      await tx.chapter.deleteMany({where: {id: {in: scope.chapterIds}}});

      if (level !== 'chapter') {
        // Blueprints go with their subject (cascade).
        await tx.subject.deleteMany({where: {id: {in: scope.subjectIds}}});
      }
      if (level === 'class' || level === 'course') {
        await tx.batch.deleteMany({where: {streamId: {in: scope.courseIds}}});
        await tx.stream.deleteMany({where: {id: {in: scope.courseIds}}});
      }
      if (level === 'class') {
        await tx.syllabusVersion.deleteMany({where: {id: {in: scope.versionIds}}});
        await tx.standard.delete({where: {id}});
      }
    },
    {timeout: 60_000, maxWait: 10_000},
  );

  await removeFiles(scope.roadmapIds, imageKeys);

  await audit({
    actorId: actor.id,
    action: AUDIT.structureDeleted,
    entity: ENTITY[level],
    entityId: id,
    before: {level, name: node.label, counts: {...impact.counts} as Record<string, number>},
  });

  return {ok: true, impact};
}

const ENTITY: Record<DeleteLevel, string> = {
  class: 'Standard',
  course: 'Stream',
  subject: 'Subject',
  chapter: 'Chapter',
};

/** A deleted chapter leaves its subject's blueprints, every version of them. */
async function dropFromBlueprints(tx: Prisma.TransactionClient, chapterId: string): Promise<void> {
  const chapter = await tx.chapter.findUnique({
    where: {id: chapterId},
    select: {code: true, subjectId: true},
  });
  if (!chapter) return;

  const blueprints = await tx.blueprint.findMany({where: {subjectId: chapter.subjectId}});
  for (const blueprint of blueprints) {
    const data = blueprint.data as unknown as Blueprint;
    if (!data?.matrix?.[chapter.code] && !data?.optionalMatrix?.[chapter.code]) continue;
    const matrix = {...data.matrix};
    const optionalMatrix = {...data.optionalMatrix};
    delete matrix[chapter.code];
    delete optionalMatrix[chapter.code];
    await tx.blueprint.update({
      where: {id: blueprint.id},
      data: {data: {...data, matrix, optionalMatrix} as unknown as Prisma.InputJsonValue},
    });
  }
}

/**
 * Roadmap bundles (HTML, PDFs, raster, thumbnail, the upload) and question
 * images. After the commit, and best effort: a file that will not delete is
 * logged, never a reason to undo a delete the teacher confirmed.
 */
async function removeFiles(roadmapIds: readonly string[], imageKeys: readonly string[]) {
  const keys = [...imageKeys];
  for (const assetId of roadmapIds) {
    try {
      keys.push(...(await listKeys(`roadmaps/${assetId}/`)));
    } catch (error: unknown) {
      logger.warn('structure.delete_list_failed', {assetId, error: String(error)});
    }
  }
  for (const key of keys) {
    try {
      await deleteObject(key);
    } catch (error: unknown) {
      logger.warn('structure.delete_file_failed', {key, error: String(error)});
    }
  }
}

/**
 * Who may delete what, for drawing the Delete buttons: the same rule as
 * `mayDelete`, with the school read once for the whole tree.
 */
export async function deletePolicy(
  actor: CurrentUser,
): Promise<(createdById: string | null, schoolId: string | null) => boolean> {
  if (actor.role === Role.SUPER_ADMIN) return () => true;
  if (actor.role !== Role.FACULTY) return () => false;
  const school = await schoolOf(actor);
  return (createdById, schoolId) =>
    createdById === actor.id && school !== null && (schoolId ?? school) === school;
}
