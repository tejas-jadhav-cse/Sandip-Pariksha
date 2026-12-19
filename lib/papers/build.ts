import {PaperKind, Prisma, PubStatus, type QType} from '@prisma/client';
import {AUDIT, audit} from '../audit';
import {studentContextFor} from '../attempts/context';
import {type Blueprint, type SectionCode, validateBlueprint} from '../engine/blueprint';
import type {BankQuestion, ShortCell} from '../engine/paper';
import {mulberry32, newShuffleSeed} from '../engine/random';
import {prisma} from '../prisma';
import type {QuestionTypeCode} from '../questions/definition';
import {answerText} from './answer-text';
import {
  type BuildLock,
  type BuilderCell,
  type BuilderKind,
  type Completeness,
  type SlotIds,
  autoFill,
  buildLock,
  builderCells,
  builtSettings,
  checkSlots,
  completeness,
  eligibleFor,
  inBuilderPool,
  isBuiltPaper,
  itemsToSlots,
  keepEligible,
  reservationChanges,
  slotsToItems,
} from './builder';
import {PaperError} from './errors';

/**
 * The paper builder's database side (spec §12.3 `/f/papers`, §8.1).
 *
 * A built paper is stored exactly as an uploaded one is: a `Paper` with
 * `PaperItem` rows (section, position, question, OR group), so the preview,
 * publishing, student Tests → Papers, the exam screen and live exams read it
 * unchanged. What marks it as the builder's is `settings.built`, which lets
 * it be opened in the builder again while it is a Draft nobody has sat.
 *
 * The bank it draws from is the full mock's (the active syllabus version,
 * the course's subject, PUBLISHED questions), with `inPractice` ignored — a
 * question that came with a model paper may go into another paper — plus the
 * questions this paper already holds. A live exam paper RESERVES its
 * questions from the moment it is saved (D-62), the way an uploaded live
 * paper's are created reserved, so two live papers never share a question
 * and a student does not meet it in a mock the week before the exam.
 */

export interface BuilderScope {
  courseId: string;
  courseCode: string;
  courseName: string;
  subjectId: string;
  versionId: string;
  blueprint: Blueprint;
  blueprintOk: boolean;
  chapters: {code: string; number: number; name: string}[];
  cells: BuilderCell[];
}

/**
 * The course's active syllabus version, its subject and blueprint — the same
 * scoping a student's mock is drawn in, from the same code.
 */
export async function builderScope(actorId: string, courseId: string): Promise<BuilderScope> {
  const course = await prisma.stream.findUnique({
    where: {id: courseId},
    select: {id: true, code: true, name: true},
  });
  if (!course) throw new PaperError('That course is no longer there', 'courseGone');

  const context = await studentContextFor(actorId, course.code, true);
  if (!context) {
    throw new PaperError('This course has no active syllabus with a blueprint', 'noBlueprint');
  }

  return {
    courseId: course.id,
    courseCode: course.code,
    courseName: course.name,
    subjectId: context.subjectId,
    versionId: context.versionId,
    blueprint: context.blueprint,
    blueprintOk: validateBlueprint(context.blueprint).ok,
    chapters: context.chapters.map(({code, number, name}) => ({code, number, name})),
    cells: builderCells(context.blueprint),
  };
}

// ---------------------------------------------------------------------------
// The pool and what a teacher sees of each question
// ---------------------------------------------------------------------------

interface PoolQuestion extends BankQuestion {
  status: PubStatus;
}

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

/**
 * Questions any student of the course can open today: those in a published
 * model paper, PYQ or series paper. A live exam paper does not take them.
 */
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

/**
 * The questions a built paper may hold (`inBuilderPool`): the PUBLISHED bank
 * of the course's subject in the active version, and the questions this
 * paper already holds back for itself; for a live exam paper, not those
 * students can already open in a published paper. Optionally one chapter
 * and type, or just some ids.
 */
async function poolFor(
  scope: BuilderScope,
  kind: BuilderKind,
  ownIds: ReadonlySet<string>,
  filter: {chapterCode?: string; type?: QuestionTypeCode; ids?: readonly string[]} = {},
): Promise<{pool: PoolQuestion[]; seen: Map<string, number>}> {
  const own = [...ownIds];
  const [rows, seen, exposed] = await Promise.all([
    prisma.question.findMany({
      where: {
        OR: [
          {status: PubStatus.PUBLISHED},
          ...(own.length > 0 ? [{id: {in: own}, status: PubStatus.RESERVED}] : []),
        ],
        ...(filter.type ? {type: filter.type as QType} : {}),
        ...(filter.ids ? {id: {in: [...filter.ids]}} : {}),
        concept: {
          versionId: scope.versionId,
          topic: {
            chapter: {
              subjectId: scope.subjectId,
              ...(filter.chapterCode ? {code: filter.chapterCode} : {}),
            },
          },
        },
      },
      orderBy: [{createdAt: 'asc'}, {id: 'asc'}],
      select: {
        id: true,
        type: true,
        codeLanguage: true,
        marks: true,
        conceptId: true,
        status: true,
        concept: {select: {topic: {select: {chapter: {select: {code: true}}}}}},
      },
    }),
    classSeenCounts(scope.courseId),
    kind === 'LIVE' ? exposedIds(scope.courseId) : Promise.resolve(new Set<string>()),
  ]);

  const pool = rows
    .filter((row) => inBuilderPool(row, ownIds, exposed))
    .map((row) => ({
      id: row.id,
      chapterCode: row.concept.topic.chapter.code,
      conceptId: row.conceptId,
      type: row.type,
      codeLanguage: row.codeLanguage,
      marks: row.marks,
      seenCount: seen.get(row.id) ?? 0,
      status: row.status,
    }));
  return {pool, seen};
}

/** One question as the builder shows it: enough to recognise it, and its answer. */
export interface QuestionSummary {
  id: string;
  type: QuestionTypeCode;
  body: string;
  options: string[];
  answer: string;
  conceptCode: string;
  chapterCode: string;
  codeLanguage: string | null;
  marks: number;
  /** Times it has been put in front of a student of this course. */
  seen: number;
  status: 'PUBLISHED' | 'RESERVED' | 'OTHER';
}

async function summariesOf(
  ids: readonly string[],
  seen: ReadonlyMap<string, number>,
): Promise<Map<string, QuestionSummary>> {
  if (ids.length === 0) return new Map();
  const rows = await prisma.question.findMany({
    where: {id: {in: [...ids]}},
    select: {
      id: true,
      type: true,
      body: true,
      options: true,
      answerKey: true,
      modelAnswer: true,
      codeLanguage: true,
      marks: true,
      status: true,
      concept: {select: {code: true, topic: {select: {chapter: {select: {code: true}}}}}},
    },
  });
  return new Map(
    rows.map((row) => {
      const options = Array.isArray(row.options) ? (row.options as string[]) : [];
      return [
        row.id,
        {
          id: row.id,
          type: row.type,
          body: row.body,
          options,
          answer: answerText(row.type, row.answerKey, options, row.modelAnswer),
          conceptCode: row.concept.code,
          chapterCode: row.concept.topic.chapter.code,
          codeLanguage: row.codeLanguage,
          marks: row.marks,
          seen: seen.get(row.id) ?? 0,
          status:
            row.status === PubStatus.PUBLISHED || row.status === PubStatus.RESERVED
              ? row.status
              : 'OTHER',
        },
      ];
    }),
  );
}

export type SummarySlots = Record<string, (QuestionSummary | null)[]>;

async function withSummaries(
  slots: SlotIds,
  seen: ReadonlyMap<string, number>,
): Promise<SummarySlots> {
  const ids = Object.values(slots).flatMap((row) => row.filter((id): id is string => !!id));
  const summaries = await summariesOf(ids, seen);
  return Object.fromEntries(
    Object.entries(slots).map(([key, row]) => [
      key,
      row.map((id) => (id ? (summaries.get(id) ?? null) : null)),
    ]),
  );
}

// ---------------------------------------------------------------------------
// Loading a paper into the builder
// ---------------------------------------------------------------------------

async function loadPaper(id: string) {
  return prisma.paper.findUnique({
    where: {id},
    select: {
      id: true,
      title: true,
      kind: true,
      status: true,
      streamId: true,
      durationMin: true,
      settings: true,
      forUserId: true,
      items: {select: {section: true, position: true, questionId: true}},
      _count: {select: {attempts: {where: {isPreview: false}}, liveExams: true}},
    },
  });
}

type LoadedPaper = NonNullable<Awaited<ReturnType<typeof loadPaper>>>;

function builderKindOf(kind: PaperKind): BuilderKind | null {
  if (kind === PaperKind.MODEL) return 'MODEL';
  if (kind === PaperKind.LIVE) return 'LIVE';
  return null;
}

function lockOf(paper: LoadedPaper): BuildLock {
  return buildLock({
    status: paper.status,
    attempts: paper._count.attempts,
    liveExams: paper._count.liveExams,
  });
}

/**
 * A saved paper's items as slots. Questions that left the pool since (archived,
 * moved to another syllabus) are dropped and counted, unless the paper is
 * read-only, which shows exactly what it holds.
 */
async function slotsOfPaper(
  scope: BuilderScope,
  kind: BuilderKind,
  paper: LoadedPaper,
  readOnly: boolean,
): Promise<{slots: SlotIds; dropped: number; seen: Map<string, number>}> {
  const own = new Set(paper.items.map((item) => item.questionId));
  let chapterOf: Map<string, string>;
  let seen: Map<string, number>;

  if (readOnly) {
    const [rows, counts] = await Promise.all([
      prisma.question.findMany({
        where: {id: {in: [...own]}},
        select: {id: true, concept: {select: {topic: {select: {chapter: {select: {code: true}}}}}}},
      }),
      classSeenCounts(scope.courseId),
    ]);
    chapterOf = new Map(rows.map((row) => [row.id, row.concept.topic.chapter.code]));
    seen = counts;
  } else {
    const loaded = await poolFor(scope, kind, own, {ids: [...own]});
    chapterOf = new Map(loaded.pool.map((question) => [question.id, question.chapterCode]));
    seen = loaded.seen;
  }

  const placeable = paper.items
    .filter((item) => chapterOf.has(item.questionId))
    .map((item) => ({...item, section: item.section as SectionCode}));
  const {slots, stray} = itemsToSlots(scope.cells, placeable, chapterOf);
  return {slots, dropped: paper.items.length - placeable.length + stray.length, seen};
}

export interface BuilderView {
  paperId: string | null;
  courseId: string;
  kind: BuilderKind;
  title: string;
  durationMin: number;
  status: 'DRAFT' | 'PUBLISHED';
  lock: BuildLock;
  blueprint: Blueprint;
  blueprintOk: boolean;
  chapters: BuilderScope['chapters'];
  cells: BuilderCell[];
  slots: SummarySlots;
  /** Saved questions that can no longer be placed and leave on the next save. */
  dropped: number;
}

/** An empty paper of this kind for this course. */
export async function newBuilderView(
  actorId: string,
  courseId: string,
  kind: BuilderKind,
): Promise<BuilderView> {
  const scope = await builderScope(actorId, courseId);
  return {
    paperId: null,
    courseId: scope.courseId,
    kind,
    title: '',
    durationMin: scope.blueprint.durationMin,
    status: 'DRAFT',
    lock: null,
    blueprint: scope.blueprint,
    blueprintOk: scope.blueprintOk,
    chapters: scope.chapters,
    cells: scope.cells,
    slots: Object.fromEntries(scope.cells.map((cell) => [cell.key, Array(cell.need).fill(null)])),
    dropped: 0,
  };
}

/**
 * A saved built paper in the builder; `'notBuilt'` for an uploaded one (it has
 * its preview page instead) and null when there is no such shared paper.
 */
export async function paperBuilderView(
  actorId: string,
  paperId: string,
): Promise<BuilderView | 'notBuilt' | null> {
  const paper = await loadPaper(paperId);
  if (!paper || paper.forUserId) return null;
  const kind = builderKindOf(paper.kind);
  if (!kind || !isBuiltPaper(paper.settings)) {
    return paper.kind === PaperKind.PYQ || kind ? 'notBuilt' : null;
  }

  const scope = await builderScope(actorId, paper.streamId);
  const lock = lockOf(paper);
  const {slots, dropped, seen} = await slotsOfPaper(scope, kind, paper, lock !== null);

  return {
    paperId: paper.id,
    courseId: scope.courseId,
    kind,
    title: paper.title,
    durationMin: paper.durationMin ?? scope.blueprint.durationMin,
    status: paper.status === PubStatus.PUBLISHED ? 'PUBLISHED' : 'DRAFT',
    lock,
    blueprint: scope.blueprint,
    blueprintOk: scope.blueprintOk,
    chapters: scope.chapters,
    cells: scope.cells,
    slots: await withSummaries(slots, seen),
    dropped,
  };
}

// ---------------------------------------------------------------------------
// Working on a paper: auto-fill, candidates for a slot, save
// ---------------------------------------------------------------------------

interface Target {
  scope: BuilderScope;
  kind: BuilderKind;
  paper: LoadedPaper | null;
  /** The questions the saved paper holds. */
  own: Set<string>;
}

/** The paper being worked on, refused unless it is a built Draft nobody has sat. */
async function editableTarget(
  actorId: string,
  input: {courseId: string; paperId: string | null; kind: BuilderKind},
): Promise<Target> {
  if (!input.paperId) {
    return {
      scope: await builderScope(actorId, input.courseId),
      kind: input.kind,
      paper: null,
      own: new Set(),
    };
  }
  const paper = await loadPaper(input.paperId);
  const kind = paper ? builderKindOf(paper.kind) : null;
  if (!paper || paper.forUserId || !kind || !isBuiltPaper(paper.settings)) {
    throw new PaperError('That paper is no longer there', 'paperGone');
  }
  if (lockOf(paper)) {
    throw new PaperError('Only a draft nobody has sat can be changed', 'notEditable');
  }
  return {
    scope: await builderScope(actorId, paper.streamId),
    // A saved paper keeps its kind; only a new one takes the screen's.
    kind,
    paper,
    own: new Set(paper.items.map((item) => item.questionId)),
  };
}

export interface WorkInput {
  courseId: string;
  paperId: string | null;
  kind: BuilderKind;
  slots: SlotIds;
}

/**
 * Fills every empty slot from the bank, least seen first, the way a full mock
 * is drawn. Questions already placed stay where they are; one that left the
 * bank since the page was opened becomes an empty slot to fill.
 */
export async function autoFillBuild(
  actorId: string,
  input: WorkInput,
): Promise<{slots: SummarySlots; shortCells: ShortCell[]}> {
  const {scope, kind, own} = await editableTarget(actorId, input);
  const {pool, seen} = await poolFor(scope, kind, own);
  const byId = new Map(pool.map((question) => [question.id, question]));
  const start = keepEligible(scope.cells, byId, input.slots);
  const filled = autoFill(scope.cells, pool, start, mulberry32(newShuffleSeed()));
  return {slots: await withSummaries(filled.slots, seen), shortCells: filled.shortCells};
}

/**
 * What a slot of one cell can take: the cell's chapter and kind of question,
 * nothing already in the paper, least seen first.
 */
export async function slotCandidates(
  actorId: string,
  input: WorkInput & {cell: string},
): Promise<QuestionSummary[]> {
  const {scope, kind, own} = await editableTarget(actorId, input);
  const cell = scope.cells.find((candidate) => candidate.key === input.cell);
  if (!cell) {
    throw new PaperError('That part of the paper is not in the blueprint', 'badSlots', {count: 1});
  }

  const {pool, seen} = await poolFor(scope, kind, own, {
    chapterCode: cell.chapterCode,
    type: cell.section.type,
  });
  const eligible = eligibleFor(cell, pool, input.slots);
  const summaries = await summariesOf(
    eligible.map((question) => question.id),
    seen,
  );
  return eligible.flatMap((question) => summaries.get(question.id) ?? []);
}

export interface SaveBuildInput extends WorkInput {
  title: string;
  durationMin: number;
}

export interface SaveBuildResult {
  paperId: string;
  created: boolean;
  complete: boolean;
  shortCells: ShortCell[];
}

function checkDetails(title: string, durationMin: number): void {
  if (title.trim() === '' || title.trim().length > 200) {
    throw new PaperError('Give the paper a title', 'invalidDetails');
  }
  if (!Number.isInteger(durationMin) || durationMin < 10 || durationMin > 300) {
    throw new PaperError('Duration is a whole number of minutes, 10 to 300', 'invalidDetails');
  }
}

/**
 * Saves the paper as a Draft — complete or not; publishing is what needs it
 * complete. Creates it the first time. A live exam paper's questions are
 * reserved, and any it no longer holds go back to the bank.
 */
export async function saveBuiltPaper(
  actorId: string,
  input: SaveBuildInput,
): Promise<SaveBuildResult> {
  checkDetails(input.title, input.durationMin);
  const target = await editableTarget(actorId, input);
  return writeBuilt(actorId, target, {
    title: input.title.trim(),
    durationMin: input.durationMin,
    slots: input.slots,
    action: target.paper ? AUDIT.paperBuildSaved : AUDIT.paperBuilt,
  });
}

async function writeBuilt(
  actorId: string,
  {scope, kind, paper, own}: Target,
  input: {title: string; durationMin: number; slots: SlotIds; action: string},
): Promise<SaveBuildResult> {
  const {pool} = await poolFor(scope, kind, own);
  const byId = new Map(pool.map((question) => [question.id, question]));
  const problems = checkSlots(scope.cells, byId, input.slots);
  if (problems.length > 0) {
    throw new PaperError(
      `${problems.length} of the questions can no longer go where they are`,
      'badSlots',
      {count: problems.length},
    );
  }

  const items = slotsToItems(scope.cells, input.slots);
  const state = completeness(scope.blueprint, scope.cells, input.slots);
  const ids = items.map((item) => item.questionId);
  const before = paper ? paper.items.map((item) => item.questionId) : [];
  const rows = items.map((item) => ({
    section: item.section,
    position: item.position,
    questionId: item.questionId,
    orGroup: item.orGroup,
  }));

  const written = await prisma.$transaction(async (tx) => {
    let paperId: string;
    if (paper) {
      await tx.paperItem.deleteMany({where: {paperId: paper.id}});
      await tx.paper.update({
        where: {id: paper.id},
        data: {
          title: input.title,
          durationMin: input.durationMin,
          totalMarks: scope.blueprint.totalMarks,
          items: {create: rows},
        },
      });
      paperId = paper.id;
    } else {
      const created = await tx.paper.create({
        data: {
          title: input.title,
          kind: kind === 'LIVE' ? PaperKind.LIVE : PaperKind.MODEL,
          streamId: scope.courseId,
          durationMin: input.durationMin,
          totalMarks: scope.blueprint.totalMarks,
          status: PubStatus.DRAFT,
          createdById: actorId,
          settings: builtSettings(kind),
          items: {create: rows},
        },
        select: {id: true},
      });
      paperId = created.id;
    }

    let reserved = 0;
    let released = 0;
    if (kind === 'LIVE') {
      const elsewhere = await tx.paperItem.findMany({
        where: {
          questionId: {in: [...new Set([...before, ...ids])]},
          paperId: {not: paperId},
          paper: {kind: PaperKind.LIVE},
        },
        select: {questionId: true, question: {select: {status: true}}},
      });
      // Another live paper reserved one of these since the page was loaded.
      const taken = elsewhere.filter(
        (row) =>
          row.question.status === PubStatus.RESERVED &&
          ids.includes(row.questionId) &&
          !own.has(row.questionId),
      );
      if (taken.length > 0) {
        throw new PaperError(
          `${taken.length} of the questions were just reserved by another live paper`,
          'badSlots',
          {count: taken.length},
        );
      }
      const changes = reservationChanges(
        'LIVE',
        before,
        ids,
        new Set(elsewhere.map((row) => row.questionId)),
      );
      reserved = (
        await tx.question.updateMany({
          where: {id: {in: changes.reserve}, status: PubStatus.PUBLISHED},
          data: {status: PubStatus.RESERVED},
        })
      ).count;
      released = (
        await tx.question.updateMany({
          where: {id: {in: changes.release}, status: PubStatus.RESERVED},
          data: {status: PubStatus.PUBLISHED},
        })
      ).count;
    }
    return {paperId, reserved, released};
  });

  await audit({
    actorId,
    action: input.action,
    entity: 'Paper',
    entityId: written.paperId,
    before: paper
      ? {title: paper.title, durationMin: paper.durationMin, questions: before.length}
      : null,
    after: {
      title: input.title,
      kind,
      durationMin: input.durationMin,
      questions: ids.length,
      complete: state.complete,
      shortCells: state.shortCells.length,
      reserved: written.reserved,
      released: written.released,
    },
  });

  return {
    paperId: written.paperId,
    created: !paper,
    complete: state.complete,
    shortCells: state.shortCells,
  };
}

/**
 * A copy of a built paper as a new Draft, to change what can no longer be
 * changed in place. Questions that have left the bank since become empty
 * slots; a live paper's copy reserves what it holds.
 */
export async function duplicateBuiltPaper(
  actorId: string,
  paperId: string,
  title: string,
): Promise<SaveBuildResult> {
  const paper = await loadPaper(paperId);
  const kind = paper ? builderKindOf(paper.kind) : null;
  if (!paper || paper.forUserId || !kind || !isBuiltPaper(paper.settings)) {
    throw new PaperError('That paper is no longer there', 'paperGone');
  }
  checkDetails(title, paper.durationMin ?? 0);

  const scope = await builderScope(actorId, paper.streamId);
  const {slots} = await slotsOfPaper(scope, kind, paper, false);
  return writeBuilt(
    actorId,
    // The copy may hold what the original holds back for itself.
    {scope, kind, paper: null, own: new Set(paper.items.map((item) => item.questionId))},
    {
      title: title.trim(),
      durationMin: paper.durationMin ?? scope.blueprint.durationMin,
      slots,
      action: AUDIT.paperDuplicated,
    },
  );
}

// ---------------------------------------------------------------------------
// Used by the papers service: publishing and deleting a built paper
// ---------------------------------------------------------------------------

/** Where a saved built paper stands against its blueprint, for Publish. */
export async function builtPaperCompleteness(
  actorId: string,
  paperId: string,
): Promise<Completeness> {
  const paper = await loadPaper(paperId);
  const kind = paper ? builderKindOf(paper.kind) : null;
  if (!paper || !kind) throw new PaperError('That paper is no longer there', 'paperGone');
  const scope = await builderScope(actorId, paper.streamId);
  const {slots} = await slotsOfPaper(scope, kind, paper, false);
  return completeness(scope.blueprint, scope.cells, slots);
}

/**
 * The questions a built live paper holds back that should go back to the bank
 * when it is deleted: all of its reserved ones that no other live paper holds.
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
  return reservationChanges('LIVE', ids, [], new Set(elsewhere.map((row) => row.questionId)))
    .release;
}

export async function releaseQuestions(ids: readonly string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const result = await prisma.question.updateMany({
    where: {id: {in: [...ids]}, status: PubStatus.RESERVED},
    data: {status: PubStatus.PUBLISHED},
  });
  return result.count;
}
