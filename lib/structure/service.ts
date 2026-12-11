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
 * **Nothing is ever deleted while it holds anything.** A class with students,
 * a subject with questions, a chapter with a paper behind it — those are
 * archived, which hides them from students and leaves every mark, attempt and
 * question exactly where it was. A delete that quietly took a year of work
 * with it is not a convenience.
 */

export interface ChapterNode {
  id: string;
  number: number;
  code: string;
  name: string;
  /** What is attached, and therefore what may not be deleted. */
  counts: {questions: number; roadmaps: number};
}

export interface SubjectNode {
  id: string;
  name: string;
  code: string | null;
  order: number;
  archived: boolean;
  hasBlueprint: boolean;
  chapters: ChapterNode[];
}

export interface CourseNode {
  id: string;
  code: string;
  name: string;
  order: number;
  students: number;
  subjects: SubjectNode[];
}

export interface ClassNode {
  id: string;
  number: number;
  name: string;
  order: number;
  /** "Coming soon" for students; the mirror of the old `isLive`. */
  comingSoon: boolean;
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
          streams: {
            orderBy: [{order: 'asc'}, {name: 'asc'}],
            select: {
              id: true,
              code: true,
              name: true,
              order: true,
              subjects: {
                orderBy: [{order: 'asc'}, {name: 'asc'}],
                select: {
                  id: true,
                  name: true,
                  code: true,
                  order: true,
                  archived: true,
                  blueprints: {select: {id: true}, take: 1},
                  chapters: {
                    where: {version: {status: VersionStatus.ACTIVE}},
                    orderBy: {number: 'asc'},
                    select: {id: true, number: true, code: true, name: true},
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
      courses: row.streams.map((course) => ({
        id: course.id,
        code: course.code,
        name: course.name,
        order: course.order,
        students: studentsByCourse.get(course.id) ?? 0,
        subjects: course.subjects.map((subject) => ({
          id: subject.id,
          name: subject.name,
          code: subject.code,
          order: subject.order,
          archived: subject.archived,
          hasBlueprint: subject.blueprints.length > 0,
          chapters: subject.chapters.map((chapter) => ({
            id: chapter.id,
            number: chapter.number,
            code: chapter.code,
            name: chapter.name,
            counts: {
              questions: questionsByChapter.get(chapter.id) ?? 0,
              roadmaps: roadmapsByChapter.get(chapter.id) ?? 0,
            },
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

export type StructureOutcome = {ok: true; id?: string} | {ok: false; message: string};

/** A class under a school. Only the super admin makes schools; faculty make these. */
export async function addClass(
  actor: CurrentUser,
  input: {schoolId: string; name: string; number: number},
): Promise<StructureOutcome> {
  const name = input.name.trim();
  if (!name) return {ok: false, message: 'Give the class a name'};
  if (!Number.isInteger(input.number) || input.number < 1 || input.number > 20) {
    return {ok: false, message: 'A class number is between 1 and 20'};
  }

  const clash = await prisma.standard.findUnique({where: {number: input.number}});
  if (clash) return {ok: false, message: `Class ${input.number} already exists`};

  const created = await prisma.standard.create({
    data: {
      schoolId: input.schoolId,
      number: input.number,
      name,
      order: input.number,
      // A new class has no syllabus yet, so it is coming soon by default.
      isLive: false,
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
  if (!name) return {ok: false, message: 'Give the course a name'};
  if (!/^[A-Z0-9_]{2,16}$/.test(code)) {
    return {ok: false, message: 'A course code is 2–16 letters, digits or underscores'};
  }
  if (await prisma.stream.findUnique({where: {code}})) {
    return {ok: false, message: `The code ${code} is already in use`};
  }

  const last = await prisma.stream.findFirst({
    where: {standardId: input.classId},
    orderBy: {order: 'desc'},
    select: {order: true},
  });

  const created = await prisma.stream.create({
    data: {standardId: input.classId, name, code, order: (last?.order ?? -1) + 1},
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
  if (!name) return {ok: false, message: 'Give the subject a name'};

  const clash = await prisma.subject.findUnique({
    where: {courseId_name: {courseId: input.courseId, name}},
  });
  if (clash) return {ok: false, message: `${name} is already a subject in this course`};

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
  if (!name) return {ok: false, message: 'Give the chapter a name'};
  if (!Number.isInteger(input.number) || input.number < 1 || input.number > 99) {
    return {ok: false, message: 'A chapter number is between 1 and 99'};
  }

  const subject = await prisma.subject.findUnique({
    where: {id: input.subjectId},
    select: {id: true, course: {select: {id: true, code: true, standardId: true}}},
  });
  if (!subject) return {ok: false, message: 'That subject is gone'};

  const version = await prisma.syllabusVersion.findFirst({
    where: {standardId: subject.course.standardId, status: VersionStatus.ACTIVE},
    select: {id: true},
  });
  if (!version) {
    return {ok: false, message: 'That class has no active syllabus version yet'};
  }

  const code = `${subject.course.code}-${input.number}`;
  if (await prisma.chapter.findUnique({where: {versionId_code: {versionId: version.id, code}}})) {
    return {ok: false, message: `Chapter ${input.number} already exists here`};
  }

  const created = await prisma.chapter.create({
    data: {
      versionId: version.id,
      streamId: subject.course.id,
      subjectId: subject.id,
      number: input.number,
      code,
      name,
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
  if (!trimmed) return {ok: false, message: 'A name cannot be empty'};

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

/**
 * Deletes a node, but only when it is empty.
 *
 * "Empty" is checked against what would actually be lost: students under a
 * course, questions or roadmaps under a subject, questions or papers under a
 * chapter. Anything else is offered Archive instead.
 */
export async function deleteNode(
  actor: CurrentUser,
  level: StructureLevel,
  id: string,
): Promise<StructureOutcome> {
  if (level === 'class') {
    const courses = await prisma.stream.count({where: {standardId: id}});
    if (courses > 0) return {ok: false, message: 'That class still has courses in it'};
    await prisma.standard.delete({where: {id}});
  } else if (level === 'course') {
    const [students, subjects] = await Promise.all([
      prisma.studentProfile.count({where: {streamId: id}}),
      prisma.subject.count({where: {courseId: id}}),
    ]);
    if (students > 0) return {ok: false, message: 'Students are in that course'};
    if (subjects > 0) return {ok: false, message: 'That course still has subjects in it'};
    await prisma.stream.delete({where: {id}});
  } else if (level === 'subject') {
    const [chapters, roadmaps] = await Promise.all([
      prisma.chapter.count({where: {subjectId: id}}),
      prisma.roadmapAsset.count({where: {subjectId: id}}),
    ]);
    if (chapters > 0) return {ok: false, message: 'That subject still has chapters in it'};
    if (roadmaps > 0) return {ok: false, message: 'That subject still has a roadmap'};
    await prisma.subject.delete({where: {id}});
  } else {
    const [questions, roadmaps, content] = await Promise.all([
      prisma.question.count({where: {concept: {topic: {chapterId: id}}}}),
      prisma.roadmapAsset.count({where: {chapterId: id}}),
      prisma.contentItem.count({where: {chapterId: id}}),
    ]);
    if (questions > 0) return {ok: false, message: 'Questions are tagged to that chapter'};
    if (roadmaps > 0) return {ok: false, message: 'That chapter has a roadmap'};
    if (content > 0) return {ok: false, message: 'That chapter has uploaded notes'};
    await prisma.chapter.delete({where: {id}});
  }

  await audit({
    actorId: actor.id,
    action: AUDIT.structureDeleted,
    entity: entityFor(level),
    entityId: id,
    before: {level},
  });
  return {ok: true};
}

function entityFor(level: StructureLevel): string {
  if (level === 'class') return 'Standard';
  if (level === 'course') return 'Stream';
  if (level === 'subject') return 'Subject';
  return 'Chapter';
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
