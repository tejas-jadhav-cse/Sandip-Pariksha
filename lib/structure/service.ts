import {VersionStatus} from '@prisma/client';
import {AUDIT, audit} from '../audit';
import type {CurrentUser} from '../auth/current-user';
import {prisma} from '../prisma';

/**
 * School › Class › Course › Subject › Chapter (M10A §2.1, §7.0).
 *
 * Structure comes first: nothing a teacher uploads, writes or sets exists
 * outside this tree, so this is the one place it is read and changed.
 *
 * The tables still say Standard and Stream (D-89); everything a person reads
 * says Class and Course. The translation happens here rather than in each
 * screen, so there is one place to look when the two disagree.
 *
 * Deleting is in `./delete.ts` (D-124): a real delete with everything under
 * it, refused while students or anybody's results hang off it. Archiving is
 * still here, and still the gentler answer — it hides a node from students
 * and leaves every mark, attempt and question exactly where it was.
 */

export interface ChapterNode {
  id: string;
  number: number;
  code: string;
  name: string;
  /** What is attached. */
  counts: {questions: number; roadmaps: number};
  createdById: string | null;
}

export interface SubjectNode {
  id: string;
  name: string;
  code: string | null;
  order: number;
  archived: boolean;
  hasBlueprint: boolean;
  createdById: string | null;
  chapters: ChapterNode[];
}

export interface CourseNode {
  id: string;
  code: string;
  name: string;
  order: number;
  students: number;
  createdById: string | null;
  subjects: SubjectNode[];
}

export interface ClassNode {
  id: string;
  number: number;
  name: string;
  order: number;
  /** "Coming soon" for students; the mirror of the old `isLive`. */
  comingSoon: boolean;
  createdById: string | null;
  courses: CourseNode[];
}

export interface SchoolNode {
  id: string;
  code: string;
  name: string;
  shortName: string | null;
  classes: ClassNode[];
}

/** The whole tree, as the structure screen and the context bar show it. */
export async function structureTree(): Promise<SchoolNode[]> {
  const [schools, classes, activeVersions, questionCounts, roadmapCounts, studentCounts] =
    await Promise.all([
      prisma.school.findMany({orderBy: [{order: 'asc'}, {name: 'asc'}]}),
      prisma.standard.findMany({
        orderBy: [{order: 'asc'}, {number: 'asc'}],
        select: {
          id: true,
          number: true,
          name: true,
          order: true,
          isLive: true,
          schoolId: true,
          createdById: true,
          streams: {
            orderBy: [{order: 'asc'}, {name: 'asc'}],
            select: {
              id: true,
              code: true,
              name: true,
              order: true,
              createdById: true,
              subjects: {
                orderBy: [{order: 'asc'}, {name: 'asc'}],
                select: {
                  id: true,
                  name: true,
                  code: true,
                  order: true,
                  archived: true,
                  createdById: true,
                  blueprints: {select: {id: true}, take: 1},
                  chapters: {
                    where: {version: {status: VersionStatus.ACTIVE}},
                    orderBy: {number: 'asc'},
                    select: {id: true, number: true, code: true, name: true, createdById: true},
                  },
                },
              },
            },
          },
        },
      }),
      prisma.syllabusVersion.findMany({
        where: {status: VersionStatus.ACTIVE},
        select: {id: true},
      }),
      // One grouped count each, rather than a count per chapter: a syllabus
      // is a couple of hundred rows and this page is opened constantly.
      prisma.question.groupBy({
        by: ['conceptId'],
        _count: {_all: true},
      }),
      prisma.roadmapAsset.groupBy({by: ['chapterId'], _count: {_all: true}}),
      prisma.studentProfile.groupBy({by: ['streamId'], _count: {_all: true}}),
    ]);

  void activeVersions;

  const conceptChapter = await prisma.concept.findMany({
    where: {id: {in: questionCounts.map((row) => row.conceptId)}},
    select: {id: true, topic: {select: {chapterId: true}}},
  });
  const chapterByConcept = new Map(
    conceptChapter.map((row) => [row.id, row.topic.chapterId] as const),
  );

  const questionsByChapter = new Map<string, number>();
  for (const row of questionCounts) {
    const chapterId = chapterByConcept.get(row.conceptId);
    if (!chapterId) continue;
    questionsByChapter.set(chapterId, (questionsByChapter.get(chapterId) ?? 0) + row._count._all);
  }

  const roadmapsByChapter = new Map(
    roadmapCounts
      .filter((row) => row.chapterId)
      .map((row) => [row.chapterId!, row._count._all] as const),
  );
  const studentsByCourse = new Map(
    studentCounts.map((row) => [row.streamId, row._count._all] as const),
  );

  const byClass = new Map<string | null, ClassNode[]>();
  for (const row of classes) {
    const node: ClassNode = {
      id: row.id,
      number: row.number,
      name: row.name || `${row.number}`,
      order: row.order,
      comingSoon: !row.isLive,
      createdById: row.createdById,
      courses: row.streams.map((course) => ({
        id: course.id,
        code: course.code,
        name: course.name,
        order: course.order,
        students: studentsByCourse.get(course.id) ?? 0,
        createdById: course.createdById,
        subjects: course.subjects.map((subject) => ({
          id: subject.id,
          name: subject.name,
          code: subject.code,
          order: subject.order,
          archived: subject.archived,
          hasBlueprint: subject.blueprints.length > 0,
          createdById: subject.createdById,
          chapters: subject.chapters.map((chapter) => ({
            id: chapter.id,
            number: chapter.number,
            code: chapter.code,
            name: chapter.name,
            counts: {
              questions: questionsByChapter.get(chapter.id) ?? 0,
              roadmaps: roadmapsByChapter.get(chapter.id) ?? 0,
            },
            createdById: chapter.createdById,
          })),
        })),
      })),
    };
    byClass.set(row.schoolId, [...(byClass.get(row.schoolId) ?? []), node]);
  }

  return schools.map((school) => ({
    id: school.id,
    code: school.code,
    name: school.name,
    shortName: school.shortName,
    classes: byClass.get(school.id) ?? [],
  }));
}

/**
 * What an add, rename or archive did. A refusal carries `code`, a message key
 * under `structure.error` (with its `values`), so the screen says it in the
 * teacher's language; `message` is the same in English, for logs and tests.
 */
export type StructureErrorCode =
  | 'classNameRequired'
  | 'classNumberRange'
  | 'classExists'
  | 'courseNameRequired'
  | 'courseCodeFormat'
  | 'courseCodeTaken'
  | 'subjectNameRequired'
  | 'subjectExists'
  | 'chapterNameRequired'
  | 'chapterNumberRange'
  | 'subjectGone'
  | 'noActiveVersion'
  | 'chapterExists'
  | 'nameRequired';

export type StructureOutcome =
  | {ok: true; id?: string}
  | {
      ok: false;
      message: string;
      code: StructureErrorCode;
      values?: Record<string, string | number>;
    };

function refuse(
  code: StructureErrorCode,
  message: string,
  values?: Record<string, string | number>,
): StructureOutcome {
  return {ok: false, message, code, values};
}

/** A class under a school. Only the super admin makes schools; faculty make these. */
export async function addClass(
  actor: CurrentUser,
  input: {schoolId: string; name: string; number: number},
): Promise<StructureOutcome> {
  const name = input.name.trim();
  if (!name) return refuse('classNameRequired', 'Give the class a name');
  if (!Number.isInteger(input.number) || input.number < 1 || input.number > 20) {
    return refuse('classNumberRange', 'A class number is between 1 and 20');
  }

  const clash = await prisma.standard.findUnique({where: {number: input.number}});
  if (clash) {
    return refuse('classExists', `Class ${input.number} already exists`, {number: input.number});
  }

  const created = await prisma.standard.create({
    data: {
      schoolId: input.schoolId,
      number: input.number,
      name,
      order: input.number,
      // A new class has no syllabus yet, so it is coming soon by default.
      isLive: false,
      createdById: actor.id,
    },
  });

  await audit({
    actorId: actor.id,
    action: AUDIT.structureClassAdded,
    entity: 'Standard',
    entityId: created.id,
    after: {name, number: input.number},
  });
  return {ok: true, id: created.id};
}

export async function addCourse(
  actor: CurrentUser,
  input: {classId: string; name: string; code: string},
): Promise<StructureOutcome> {
  const name = input.name.trim();
  const code = input.code.trim().toUpperCase();
  if (!name) return refuse('courseNameRequired', 'Give the course a name');
  if (!/^[A-Z0-9_]{2,16}$/.test(code)) {
    return refuse('courseCodeFormat', 'A course code is 2–16 letters, digits or underscores');
  }
  if (await prisma.stream.findUnique({where: {code}})) {
    return refuse('courseCodeTaken', `The code ${code} is already in use`, {code});
  }

  const last = await prisma.stream.findFirst({
    where: {standardId: input.classId},
    orderBy: {order: 'desc'},
    select: {order: true},
  });

  const created = await prisma.stream.create({
    data: {
      standardId: input.classId,
      name,
      code,
      order: (last?.order ?? -1) + 1,
      createdById: actor.id,
    },
  });

  await audit({
    actorId: actor.id,
    action: AUDIT.structureCourseAdded,
    entity: 'Stream',
    entityId: created.id,
    after: {name, code},
  });
  return {ok: true, id: created.id};
}

export async function addSubject(
  actor: CurrentUser,
  input: {courseId: string; name: string; code?: string},
): Promise<StructureOutcome> {
  const name = input.name.trim();
  if (!name) return refuse('subjectNameRequired', 'Give the subject a name');

  const clash = await prisma.subject.findUnique({
    where: {courseId_name: {courseId: input.courseId, name}},
  });
  if (clash) {
    return refuse('subjectExists', `${name} is already a subject in this course`, {name});
  }

  const last = await prisma.subject.findFirst({
    where: {courseId: input.courseId},
    orderBy: {order: 'desc'},
    select: {order: true},
  });

  const created = await prisma.subject.create({
    data: {
      courseId: input.courseId,
      name,
      code: input.code?.trim() || null,
      order: (last?.order ?? -1) + 1,
      createdById: actor.id,
    },
  });

  await audit({
    actorId: actor.id,
    action: AUDIT.structureSubjectAdded,
    entity: 'Subject',
    entityId: created.id,
    after: {name, courseId: input.courseId},
  });
  return {ok: true, id: created.id};
}

/**
 * A chapter under a subject.
 *
 * Chapters live in a syllabus version, so a new one joins the active version
 * of its class. A subject whose class has no active version cannot take
 * chapters yet, and says so rather than creating an orphan.
 */
export async function addChapter(
  actor: CurrentUser,
  input: {subjectId: string; number: number; name: string},
): Promise<StructureOutcome> {
  const name = input.name.trim();
  if (!name) return refuse('chapterNameRequired', 'Give the chapter a name');
  if (!Number.isInteger(input.number) || input.number < 1 || input.number > 99) {
    return refuse('chapterNumberRange', 'A chapter number is between 1 and 99');
  }

  const subject = await prisma.subject.findUnique({
    where: {id: input.subjectId},
    select: {id: true, course: {select: {id: true, code: true, standardId: true}}},
  });
  if (!subject) return refuse('subjectGone', 'That subject is gone');

  const version = await prisma.syllabusVersion.findFirst({
    where: {standardId: subject.course.standardId, status: VersionStatus.ACTIVE},
    select: {id: true},
  });
  if (!version) {
    return refuse('noActiveVersion', 'That class has no active syllabus version yet');
  }

  const code = `${subject.course.code}-${input.number}`;
  if (await prisma.chapter.findUnique({where: {versionId_code: {versionId: version.id, code}}})) {
    return refuse('chapterExists', `Chapter ${input.number} already exists here`, {
      number: input.number,
    });
  }

  const created = await prisma.chapter.create({
    data: {
      versionId: version.id,
      streamId: subject.course.id,
      subjectId: subject.id,
      number: input.number,
      code,
      name,
      createdById: actor.id,
    },
  });

  await audit({
    actorId: actor.id,
    action: AUDIT.structureChapterAdded,
    entity: 'Chapter',
    entityId: created.id,
    after: {code, name},
  });
  return {ok: true, id: created.id};
}

export type StructureLevel = 'class' | 'course' | 'subject' | 'chapter';

export async function renameNode(
  actor: CurrentUser,
  level: StructureLevel,
  id: string,
  name: string,
): Promise<StructureOutcome> {
  const trimmed = name.trim();
  if (!trimmed) return refuse('nameRequired', 'A name cannot be empty');

  if (level === 'class') {
    const before = await prisma.standard.findUnique({where: {id}, select: {name: true}});
    await prisma.standard.update({where: {id}, data: {name: trimmed}});
    await write(actor, 'Standard', id, before?.name, trimmed);
  } else if (level === 'course') {
    const before = await prisma.stream.findUnique({where: {id}, select: {name: true}});
    await prisma.stream.update({where: {id}, data: {name: trimmed}});
    await write(actor, 'Stream', id, before?.name, trimmed);
  } else if (level === 'subject') {
    const before = await prisma.subject.findUnique({where: {id}, select: {name: true}});
    await prisma.subject.update({where: {id}, data: {name: trimmed}});
    await write(actor, 'Subject', id, before?.name, trimmed);
  } else {
    const before = await prisma.chapter.findUnique({where: {id}, select: {name: true}});
    await prisma.chapter.update({where: {id}, data: {name: trimmed}});
    await write(actor, 'Chapter', id, before?.name, trimmed);
  }

  return {ok: true};
}

/**
 * Hides a class, course or subject from students.
 *
 * Archiving rather than deleting is the default everywhere a node holds
 * anything. A class is "coming soon"; a subject is archived; a course with
 * students stays, because a course is where a student's account points and
 * removing it would leave them pointing at nothing.
 */
export async function setArchived(
  actor: CurrentUser,
  level: 'class' | 'subject',
  id: string,
  archived: boolean,
): Promise<StructureOutcome> {
  if (level === 'class') {
    await prisma.standard.update({where: {id}, data: {isLive: !archived}});
  } else {
    await prisma.subject.update({where: {id}, data: {archived}});
  }

  await audit({
    actorId: actor.id,
    action: archived ? AUDIT.structureArchived : AUDIT.structureRestored,
    entity: level === 'class' ? 'Standard' : 'Subject',
    entityId: id,
    after: {archived},
  });
  return {ok: true};
}

async function write(
  actor: CurrentUser,
  entity: string,
  entityId: string,
  before: string | undefined,
  after: string,
): Promise<void> {
  await audit({
    actorId: actor.id,
    action: AUDIT.structureRenamed,
    entity,
    entityId,
    before: before ? {name: before} : undefined,
    after: {name: after},
  });
}
