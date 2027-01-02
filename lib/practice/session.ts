import {type QType} from '@prisma/client';
import type {StudentContext} from '../attempts/context';
import type {KeyedQuestion} from '../engine/check';
import type {Difficulty} from '../engine/difficulty';
import {mulberry32, newShuffleSeed} from '../engine/random';
import type {ScoringRules} from '../engine/score';
import {type ViewQuestion, type ViewableQuestion, buildPaperView} from '../engine/view';
import {prisma} from '../prisma';
import {scoringRules} from '../scoring';
import {type BundleQuestion, PRACTICE_TYPES, chapterBundle} from './bundle';
import {pickBatch} from './batch';

/**
 * Starting a practice session (v2 §4): ONE request — the page that opens the
 * session — returns the whole batch, answers and explanations included, and
 * the browser checks every answer itself. Nothing more is asked of the server
 * until the session ends and posts its summary.
 *
 * The answers are therefore readable in the browser's developer tools. That
 * is the owner's accepted trade for practice only: mock tests, papers, test
 * series and live exams keep their keys on the server (spec §8.3).
 */

export type PracticeScope =
  | {kind: 'CHAPTER'; chapterCode: string}
  | {kind: 'CONCEPT'; conceptCodes: string[]}
  | {kind: 'TYPE'; type: QType};

export type SessionQuestion = ViewQuestion;

export interface PracticeBatch {
  scope: PracticeScope;
  /** For the summary: which chapter or concept this session was about. */
  chapterId: string | null;
  conceptId: string | null;
  /** Names the page heading uses. */
  chapterName: string | null;
  conceptNames: string[];
  seed: number;
  questions: SessionQuestion[];
  keys: KeyedQuestion[];
  rules: ScoringRules;
}

export async function startPracticeSession(
  context: StudentContext,
  scope: PracticeScope,
  /** `level` keeps to one difficulty; without it every level is drawn. */
  options: {size?: number; level?: Difficulty} = {},
): Promise<PracticeBatch | null> {
  const rng = mulberry32(newShuffleSeed());
  let pool: BundleQuestion[] = [];
  let chapterId: string | null = null;
  let conceptId: string | null = null;
  let chapterName: string | null = null;
  let conceptNames: string[] = [];

  switch (scope.kind) {
    case 'CHAPTER': {
      const chapter = context.chapters.find((entry) => entry.code === scope.chapterCode);
      if (!chapter) return null;
      pool = await chapterBundle(context, chapter);
      chapterId = chapter.id;
      chapterName = `${chapter.number} ${chapter.name}`;
      break;
    }
    case 'CONCEPT': {
      const concepts = await prisma.concept.findMany({
        where: {
          code: {in: scope.conceptCodes.slice(0, 20)},
          versionId: context.versionId,
          topic: {chapter: {subjectId: context.subjectId}},
        },
        select: {id: true, name: true, topic: {select: {chapterId: true}}},
      });
      if (concepts.length === 0) return null;
      const ids = new Set(concepts.map((concept) => concept.id));
      const chapterIds = new Set(concepts.map((concept) => concept.topic.chapterId));
      pool = (await bundlesFor(context, chapterIds)).filter((question) =>
        ids.has(question.conceptId),
      );
      conceptNames = concepts.map((concept) => concept.name);
      if (concepts.length === 1) {
        conceptId = concepts[0]!.id;
        chapterId = concepts[0]!.topic.chapterId;
      }
      break;
    }
    case 'TYPE': {
      if (!PRACTICE_TYPES.includes(scope.type)) return null;
      pool = (await bundlesFor(context)).filter((question) => question.type === scope.type);
      break;
    }
  }

  if (options.level) pool = pool.filter((question) => question.difficulty === options.level);

  const items = pickBatch(pool, rng, {size: options.size});
  if (items.length === 0) {
    return {
      scope,
      chapterId,
      conceptId,
      chapterName,
      conceptNames,
      seed: 0,
      questions: [],
      keys: [],
      rules: await scoringRules(),
    };
  }

  const byId = new Map(pool.map((question) => [question.id, question]));
  const chosen = items.map((item) => byId.get(item.questionId)!);
  const seed = newShuffleSeed();
  const view = buildPaperView(seed, items, chosen.map(viewable)).flatMap(
    (section) => section.questions,
  );

  const rules = await scoringRules();

  return {
    scope,
    chapterId,
    conceptId,
    chapterName,
    conceptNames,
    seed,
    questions: view,
    keys: chosen.map((question) => ({
      id: question.id,
      type: question.type,
      options: question.options,
      answerKey: question.answerKey,
      acceptedAnswers: question.acceptedAnswers,
      marks: question.marks,
      explanation: question.explanation,
    })),
    rules,
  };
}

/** The bundles of the given chapters, or of every chapter in the subject. */
async function bundlesFor(
  context: StudentContext,
  chapterIds?: ReadonlySet<string>,
): Promise<BundleQuestion[]> {
  const chapters = context.chapters.filter((chapter) => !chapterIds || chapterIds.has(chapter.id));
  const bundles = await Promise.all(chapters.map((chapter) => chapterBundle(context, chapter)));
  return bundles.flat();
}

function viewable(question: BundleQuestion): ViewableQuestion {
  return {
    id: question.id,
    type: question.type,
    body: question.body,
    marks: question.marks,
    codeLanguage: question.codeLanguage,
    options: question.options as ViewableQuestion['options'],
    matchRight: typeof question.answerKey === 'string' ? question.answerKey : null,
  };
}
