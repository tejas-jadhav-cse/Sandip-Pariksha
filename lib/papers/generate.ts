import {LiveState, PaperKind, Prisma, PubStatus} from '@prisma/client';
import {studentContextFor} from '../attempts/context';
import {AUDIT, audit} from '../audit';
import {type Blueprint, type SectionCode, validateBlueprint} from '../engine/blueprint';
import {type DifficultyCounts, type DifficultyMix, noQuestions} from '../engine/difficulty';
import {
  type BankQuestion,
  type PaperRecipe,
  type ShortCell,
  fitsSection,
  generateFromRecipe,
} from '../engine/paper';
import {mulberry32, newShuffleSeed} from '../engine/random';
import {prisma} from '../prisma';
import {courseChoices} from '../structure/courses';
import {type SharedKind, builtSettings, inSharedPool, missingCells} from './built';
import {PaperError} from './errors';

/**
 * Papers generated from the question bank (D-171).
 *
 * The bank is the one thing faculty upload; every shared paper — for a live
 * exam, or for students to practise — is drawn from it here, by the same
 * engine that draws a student's own mock test. A teacher chooses the
 * chapters, the question types and the difficulty mix, never the questions.
 *
 * A paper is stored as rows (section, position, question, OR group), so the
 * preview, Tests → Papers, the exam screen and live exams read it unchanged.
 *
 * A live exam paper RESERVES its questions from the moment it is made (D-62),
 * so two live papers never share one and a student does not meet it in a mock
 * the week before the exam.
 */

interface Scope {
  courseId: string;
  courseName: string;
  subjectId: string;
  versionId: string;
  blueprint: Blueprint;
  chapters: {code: string; number: number; name: string}[];
}

/**
 * The course's active syllabus version, its subject and blueprint — the same
 * scoping a student's mock is drawn in, from the same code.
 */
async function scopeOf(actorId: string, courseId: string): Promise<Scope> {
  const course = await prisma.stream.findUnique({
    where: {id: courseId},
    select: {id: true, code: true, name: true},
  });
  if (!course) throw new PaperError('That course is no longer there', 'courseGone');

  const context = await studentContextFor(actorId, course.code, true);
  if (!context || !validateBlueprint(context.blueprint).ok) {
    throw new PaperError('This course has no active syllabus with a blueprint', 'noBlueprint');
  }

  return {
    courseId: course.id,
    courseName: course.name,
    subjectId: context.subjectId,
    versionId: context.versionId,
    blueprint: context.blueprint,
    chapters: context.chapters.map(({code, number, name}) => ({code, number, name})),
  };
}

/** What the generator form needs to know about a course. */
export interface GeneratorCourse {
  id: string;
  label: string;
  blueprint: Blueprint;
  chapters: Scope['chapters'];
  /** Approved questions, by chapter and section, at each level. */
  bank: Record<string, Partial<Record<SectionCode, DifficultyCounts>>>;
}

/** Every course a paper can be generated for: one with a working blueprint. */
export async function generatorCourses(
  actorId: string,
  onlyCourseId?: string,
): Promise<GeneratorCourse[]> {
  const choices = (await courseChoices()).filter(
    (choice) => onlyCourseId === undefined || choice.id === onlyCourseId,
  );
  const courses = await Promise.all(
    choices.map(async ({id, label}): Promise<GeneratorCourse | null> => {
      let scope: Scope;
      try {
        scope = await scopeOf(actorId, id);
      } catch (error) {
        if (error instanceof PaperError) return null;
        throw error;
      }
      const rows = await prisma.question.findMany({
        where: {
          status: PubStatus.PUBLISHED,
          concept: {versionId: scope.versionId, topic: {chapter: {subjectId: scope.subjectId}}},
        },
        select: {
          type: true,
          codeLanguage: true,
          difficulty: true,
          concept: {select: {topic: {select: {chapter: {select: {code: true}}}}}},
        },
      });
      const bank: GeneratorCourse['bank'] = {};
      for (const row of rows) {
        const chapter = (bank[row.concept.topic.chapter.code] ??= {});
        for (const section of scope.blueprint.sections) {
          if (fitsSection(row, section))
            (chapter[section.code] ??= noQuestions())[row.difficulty] += 1;
        }
      }
      return {id, label, blueprint: scope.blueprint, chapters: scope.chapters, bank};
    }),
  );
  return courses.filter((course): course is GeneratorCourse => course !== null);
}

// ---------------------------------------------------------------------------
// The pool
// ---------------------------------------------------------------------------

/**
 * How many times each question of the course has been put in front of a
 * student: once per (non-preview) attempt on a paper holding it, rowed or
 * listed (D-117). Practice sessions keep no per-question record (D-113), so
 * they do not count.
 */
async function classSeenCounts(courseId: string): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<{questionId: string; seen: number}[]>(Prisma.sql`
    SELECT seen.q AS "questionId", count(*)::int AS seen FROM (
      SELECT i."questionId" AS q
        FROM "Attempt" a
        JOIN "Paper" p ON p.id = a."paperId"
        JOIN "PaperItem" i ON i."paperId" = p.id
       WHERE p."streamId" = ${courseId} AND a."isPreview" = false
      UNION ALL
      SELECT e->>'q' AS q
        FROM "Attempt" a
        JOIN "Paper" p ON p.id = a."paperId"
        CROSS JOIN LATERAL jsonb_array_elements(p."itemList") e
       WHERE p."streamId" = ${courseId} AND a."isPreview" = false
         AND jsonb_typeof(p."itemList") = 'array'
    ) seen
    GROUP BY seen.q`);
  return new Map(rows.map((row) => [row.questionId, Number(row.seen)]));
}

/** Questions any student of the course can open today, in a published paper. */
async function exposedIds(courseId: string): Promise<Set<string>> {
  const rows = await prisma.paperItem.findMany({
    where: {
      paper: {
        streamId: courseId,
        forUserId: null,
        status: PubStatus.PUBLISHED,
        kind: {in: [PaperKind.MODEL, PaperKind.PYQ, PaperKind.SERIES]},
      },
    },
    select: {questionId: true},
    distinct: ['questionId'],
  });
  return new Set(rows.map((row) => row.questionId));
}

/** Held back only by live exams that are over: every live paper holding it has run. */
const SPENT = {
  status: PubStatus.RESERVED,
  paperItems: {
    none: {
      paper: {
        kind: PaperKind.LIVE,
        OR: [{liveExams: {none: {}}}, {liveExams: {some: {state: {not: LiveState.ENDED}}}}],
      },
    },
  },
} satisfies Prisma.QuestionWhereInput;

/**
 * What being in a published practice paper adds to a question's seen count
 * when a live paper is drawn: more than any real count, so it is taken only
 * when nothing else fits. Not barred, because everything comes from one bank
 * and a few practice papers would otherwise leave no live paper to make.
 */
const OPEN_TO_STUDENTS = 1_000_000;

/**
 * The questions a shared paper may draw (`inSharedPool`). Those of the paper
 * being replaced stay available, but count as seen once more than they were,
 * so "Generate again" brings new questions while the bank has them.
 */
async function poolFor(
  scope: Scope,
  kind: SharedKind,
  ownIds: ReadonlySet<string>,
): Promise<BankQuestion[]> {
  const own = [...ownIds];
  const [rows, seen, exposed, spent] = await Promise.all([
    prisma.question.findMany({
      where: {
        OR: [
          {status: PubStatus.PUBLISHED},
          ...(own.length > 0 ? [{id: {in: own}, status: PubStatus.RESERVED}] : []),
          ...(kind === 'LIVE' ? [SPENT] : []),
        ],
        concept: {versionId: scope.versionId, topic: {chapter: {subjectId: scope.subjectId}}},
      },
      orderBy: [{createdAt: 'asc'}, {id: 'asc'}],
      select: {
        id: true,
        type: true,
        codeLanguage: true,
        marks: true,
        difficulty: true,
        conceptId: true,
        status: true,
        concept: {select: {topic: {select: {chapter: {select: {code: true}}}}}},
      },
    }),
    classSeenCounts(scope.courseId),
    kind === 'LIVE' ? exposedIds(scope.courseId) : Promise.resolve(new Set<string>()),
    kind === 'LIVE'
      ? prisma.question
          .findMany({where: SPENT, select: {id: true}})
          .then((found) => new Set(found.map((row) => row.id)))
      : Promise.resolve(new Set<string>()),
  ]);

  return rows
    .filter((row) => inSharedPool(row, ownIds, spent))
    .map((row) => ({
      id: row.id,
      chapterCode: row.concept.topic.chapter.code,
      conceptId: row.conceptId,
      type: row.type,
      codeLanguage: row.codeLanguage,
      marks: row.marks,
      difficulty: row.difficulty,
      seenCount:
        (seen.get(row.id) ?? 0) +
        (ownIds.has(row.id) ? 1 : 0) +
        (exposed.has(row.id) ? OPEN_TO_STUDENTS : 0),
    }));
}

// ---------------------------------------------------------------------------
// Generating
// ---------------------------------------------------------------------------

export interface GenerateInput extends PaperRecipe {
  courseId: string;
  kind: SharedKind;
  title: string;
  /** Minutes; null is the board's own, in proportion to the marks. */
  durationMin: number | null;
  /** An unused paper this one takes the place of ("Generate again"). */
  replaces?: string | null;
}

export interface GeneratedPaperView {
  id: string;
  title: string;
  kind: SharedKind;
  streamId: string;
  streamName: string;
  totalMarks: number;
  durationMin: number;
  questions: number;
  mix: DifficultyMix | null;
  difficulty: DifficultyCounts;
  /** A live paper's questions that are also in a practice paper students can open. */
  alsoInPractice: number;
}

export type GenerateOutcome =
  | {ok: true; paper: GeneratedPaperView; replaced: string | null}
  | {ok: false; shortCells: (ShortCell & {chapterName: string | null})[]};

/**
 * Draws a paper and stores it, ready to use: a live exam paper is offered to
 * live exams, a practice paper is open to students. A bank that cannot fill
 * it makes nothing and says which chapters and sections are short.
 *
 * The replaced paper is only named in the answer: the caller deletes it once
 * this one exists, so a failed draw never costs the teacher the old one.
 */
export async function generatePaper(
  actorId: string,
  input: GenerateInput,
): Promise<GenerateOutcome> {
  const scope = await scopeOf(actorId, input.courseId);
  const replaced = input.replaces
    ? await prisma.paper.findFirst({
        where: {
          id: input.replaces,
          streamId: scope.courseId,
          forUserId: null,
          kind: input.kind,
          settings: {path: ['built'], equals: true},
          attempts: {none: {}},
          liveExams: {none: {}},
        },
        select: {id: true, items: {select: {questionId: true}}},
      })
    : null;
  const own = new Set(replaced?.items.map((item) => item.questionId) ?? []);

  const pool = await poolFor(scope, input.kind, own);
  const made = generateFromRecipe(scope.blueprint, pool, input, mulberry32(newShuffleSeed()));
  if (!made.ok) {
    const nameOf = new Map(
      scope.chapters.map((chapter) => [chapter.code, `${chapter.number} ${chapter.name}`]),
    );
    return {
      ok: false,
      shortCells: made.shortCells.map((cell) => ({
        ...cell,
        chapterName: cell.chapterCode ? (nameOf.get(cell.chapterCode) ?? cell.chapterCode) : null,
      })),
    };
  }
  const {items, totalMarks, difficulty} = made.paper;
  if (items.length === 0) {
    throw new PaperError('Those chapters have none of those question types', 'emptyRecipe');
  }

  const durationMin = input.durationMin ?? made.paper.durationMin ?? scope.blueprint.durationMin;
  const shortAttempt = input.counts?.Q7
    ? Math.min(input.counts.Q7, input.shortAttempt ?? input.counts.Q7)
    : null;
  const title = input.title.trim() || defaultTitle(input.kind, scope.courseName);
  const ids = items.map((item) => item.questionId);

  const paperId = await prisma.$transaction(async (tx) => {
    if (input.kind === 'LIVE') {
      // One live paper reserves at a time, so two teachers generating at the
      // same moment cannot both take a question.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('live-paper-reserve'))`;
      const fresh = ids.filter((id) => !own.has(id));
      const free = await tx.question.count({
        where: {id: {in: fresh}, OR: [{status: PubStatus.PUBLISHED}, SPENT]},
      });
      // Another live paper took one of these since the bank was read.
      if (free !== fresh.length) {
        throw new PaperError('Some questions were just taken by another live paper', 'bankChanged');
      }
      await tx.question.updateMany({
        where: {id: {in: ids}, status: PubStatus.PUBLISHED},
        data: {status: PubStatus.RESERVED},
      });
    }
    const created = await tx.paper.create({
      data: {
        title,
        kind: input.kind === 'LIVE' ? PaperKind.LIVE : PaperKind.MODEL,
        streamId: scope.courseId,
        durationMin,
        totalMarks,
        status: PubStatus.PUBLISHED,
        createdById: actorId,
        settings: builtSettings(
          input.kind,
          {
            chapterCodes: [...input.chapterCodes],
            counts: input.counts,
            mix: input.mix,
            difficulty,
          },
          shortAttempt,
        ) as unknown as Prisma.InputJsonValue,
        items: {
          create: items.map(({section, position, questionId, orGroup}) => ({
            section,
            position,
            questionId,
            orGroup,
          })),
        },
      },
      select: {id: true},
    });
    return created.id;
  });

  await audit({
    actorId,
    action: AUDIT.paperGenerated,
    entity: 'Paper',
    entityId: paperId,
    after: {
      title,
      kind: input.kind,
      chapters: [...input.chapterCodes],
      counts: input.counts ? {...input.counts} : null,
      durationMin,
      mix: input.mix ? {...input.mix} : null,
      difficulty: {...difficulty},
      questions: items.length,
    },
  });

  return {
    ok: true,
    replaced: replaced?.id ?? null,
    paper: {
      id: paperId,
      title,
      kind: input.kind,
      streamId: scope.courseId,
      streamName: scope.courseName,
      totalMarks,
      durationMin,
      questions: items.length,
      mix: input.mix,
      difficulty,
      alsoInPractice: pool.filter(
        (question) => question.seenCount >= OPEN_TO_STUDENTS && ids.includes(question.id),
      ).length,
    },
  };
}

/** "Practice paper · XII Science · 2 Jan 2027, 3:15 pm". */
function defaultTitle(kind: SharedKind, courseName: string): string {
  const at = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date());
  return `${kind === 'LIVE' ? 'Live exam paper' : 'Practice paper'} · ${courseName} · ${at}`;
}

// ---------------------------------------------------------------------------
// Used by the papers service: publishing and deleting a paper from the bank
// ---------------------------------------------------------------------------

/** How many blueprint cells a paper from the old builder still has empty. */
export async function emptyCellCount(actorId: string, paperId: string): Promise<number> {
  const paper = await prisma.paper.findUnique({
    where: {id: paperId},
    select: {
      streamId: true,
      items: {
        select: {
          section: true,
          question: {
            select: {
              concept: {select: {topic: {select: {chapter: {select: {code: true}}}}}},
            },
          },
        },
      },
    },
  });
  if (!paper) throw new PaperError('That paper is no longer there', 'paperGone');
  const scope = await scopeOf(actorId, paper.streamId);
  return missingCells(
    scope.blueprint,
    paper.items.map((item) => ({
      section: item.section,
      chapterCode: item.question.concept.topic.chapter.code,
    })),
  ).length;
}

/**
 * The questions a live paper holds back that should go back to the bank when
 * it is deleted: all of its reserved ones that no other live paper holds.
 */
export async function releasableOnDelete(paperId: string): Promise<string[]> {
  const items = await prisma.paperItem.findMany({
    where: {paperId, question: {status: PubStatus.RESERVED}},
    select: {questionId: true},
  });
  const ids = items.map((item) => item.questionId);
  if (ids.length === 0) return [];
  const elsewhere = await prisma.paperItem.findMany({
    where: {questionId: {in: ids}, paperId: {not: paperId}, paper: {kind: PaperKind.LIVE}},
    select: {questionId: true},
  });
  const held = new Set(elsewhere.map((row) => row.questionId));
  return ids.filter((id) => !held.has(id));
}

export async function releaseQuestions(ids: readonly string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const result = await prisma.question.updateMany({
    where: {id: {in: [...ids]}, status: PubStatus.RESERVED},
    data: {status: PubStatus.PUBLISHED},
  });
  return result.count;
}
