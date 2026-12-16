import {AttemptStatus, PaperKind, PubStatus, QType} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
import {CHAPTER_TEST_MATCH} from '../engine/paper';
import {prisma} from '../prisma';
import {type StudentContext} from './context';
import {MATCH_PAIRS, SESSION_MAX} from '../practice/batch';
import {PRACTICE_TYPES} from '../practice/bundle';

/**
 * What a student is offered on `/s/practice` (spec §12.2).
 *
 * Only two of the six tabs have anything in them at launch, and that is the
 * honest state of the system rather than a gap to paper over: model papers,
 * past papers and test series are built by faculty (M9), so their tabs say
 * what they are waiting for.
 *
 * Nothing here creates a paper. A generated mock depends on what this student
 * has already seen, so it is drawn when they press Start, not laid out in
 * advance (spec §8.1).
 */

export interface CatalogueCard {
  /** What to build when Start is pressed, or a route when one exists. */
  id: string;
  kind: PaperKind;
  title: string;
  /** Filled in by the page, which has the translations. */
  descriptionKey: 'chapterTest' | 'fullMock';
  descriptionValues: Record<string, string | number>;
  marks: number;
  /** Where a card is measured in questions rather than marks. */
  questionCount: number | null;
  /**
   * A practice chapter: the most questions one session can show — every
   * single question, plus one match question when there are pairs to match,
   * and never more than a session's maximum (D-125).
   */
  sessionCapacity?: number;
  durationMin: number | null;
  /** 0–100 where there is history, else null. */
  accuracyPercent: number | null;
  bestMarks: number | null;
  examScreen: boolean;
}

export interface Catalogue {
  practice: CatalogueCard[];
  mocks: CatalogueCard[];
}

export async function practiceCatalogue(
  user: CurrentUser,
  context: StudentContext,
): Promise<Catalogue> {
  const [stats, bestMock] = await Promise.all([
    prisma.conceptStat.findMany({
      where: {userId: user.id},
      select: {conceptId: true, attempts: true, correct: true},
    }),
    prisma.attempt.findFirst({
      where: {
        userId: user.id,
        status: AttemptStatus.SUBMITTED,
        paper: {kind: PaperKind.FULL_MOCK},
      },
      orderBy: {scoreTotal: 'desc'},
      select: {scoreTotal: true},
    }),
  ]);

  const [conceptChapter, matchPairs, practiceCounts] = await Promise.all([
    chapterOfConcept(context),
    countMatchPairs(context),
    countPracticeQuestions(context),
  ]);

  /** chapterCode → [attempts, correct] */
  const byChapter = new Map<string, [number, number]>();
  for (const stat of stats) {
    const chapterCode = conceptChapter.get(stat.conceptId);
    if (!chapterCode) continue;
    const [attempts, correct] = byChapter.get(chapterCode) ?? [0, 0];
    byChapter.set(chapterCode, [attempts + stat.attempts, correct + stat.correct]);
  }

  const practice: CatalogueCard[] = [];

  for (const chapter of context.chapters) {
    const [attempts, correct] = byChapter.get(chapter.code) ?? [0, 0];
    const bank = practiceCounts.get(chapter.code) ?? {singles: 0, pairs: 0};
    practice.push({
      id: `chapter:${chapter.code}`,
      kind: PaperKind.CHAPTER,
      title: `${chapter.number} ${chapter.name}`,
      descriptionKey: 'chapterTest',
      descriptionValues: {},
      marks: objectiveMarks(context, chapter.code, matchPairs.get(chapter.code) ?? 0),
      // What the bank holds for practice, the way the Question bank counts it.
      questionCount: bank.singles + bank.pairs,
      sessionCapacity: Math.min(
        SESSION_MAX,
        bank.singles + (bank.pairs >= MATCH_PAIRS.min ? 1 : 0),
      ),
      durationMin: null,
      accuracyPercent: attempts > 0 ? Math.round((correct / attempts) * 100) : null,
      bestMarks: null,
      examScreen: false,
    });
  }

  return {
    practice,
    mocks: [
      {
        id: 'full-mock',
        kind: PaperKind.FULL_MOCK,
        title: `Mock test · ${context.streamName}`,
        descriptionKey: 'fullMock',
        descriptionValues: {},
        marks: context.blueprint.totalMarks,
        questionCount: null,
        durationMin: context.blueprint.durationMin,
        accuracyPercent: null,
        bestMarks: bestMock?.scoreTotal ?? null,
        examScreen: true,
      },
    ],
  };
}

/**
 * The marks a chapter test is worth — Q1 to Q5 from the blueprint, plus the
 * match question the chapter can actually build (D-48).
 *
 * The Q6 part is counted rather than read off the matrix because a chapter
 * test does not use the matrix for it: a card that promises 15 marks and
 * hands out 17 is a card nobody trusts twice.
 */
function objectiveMarks(
  context: StudentContext,
  chapterCode: string,
  availablePairs: number,
): number {
  const row = context.blueprint.matrix[chapterCode] ?? {};
  const objective = (['Q1', 'Q2', 'Q3', 'Q4', 'Q5'] as const).reduce(
    (total, code) => total + (row[code] ?? 0),
    0,
  );
  const pairs = Math.min(availablePairs, CHAPTER_TEST_MATCH.max);
  return objective + (pairs >= CHAPTER_TEST_MATCH.min ? pairs : 0);
}

/** Approved match pairs per chapter — one mark each (D-16). */
async function countMatchPairs(context: StudentContext): Promise<Map<string, number>> {
  const pairs = await prisma.question.findMany({
    where: {
      status: PubStatus.PUBLISHED,
      inPractice: true,
      type: QType.MATCH,
      concept: {
        versionId: context.versionId,
        topic: {chapter: {subjectId: context.subjectId}},
      },
    },
    select: {concept: {select: {topic: {select: {chapter: {select: {code: true}}}}}}},
  });

  const counts = new Map<string, number>();
  for (const pair of pairs) {
    const code = pair.concept.topic.chapter.code;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return counts;
}

/**
 * Approved practice questions per chapter (D-125): the same rows a session
 * draws from — PUBLISHED, Q1 to Q6, of this subject's live syllabus.
 */
async function countPracticeQuestions(
  context: StudentContext,
): Promise<Map<string, {singles: number; pairs: number}>> {
  const rows = await prisma.question.findMany({
    where: {
      status: PubStatus.PUBLISHED,
      inPractice: true,
      type: {in: [...PRACTICE_TYPES]},
      concept: {
        versionId: context.versionId,
        topic: {chapter: {subjectId: context.subjectId}},
      },
    },
    select: {type: true, concept: {select: {topic: {select: {chapter: {select: {code: true}}}}}}},
  });

  const counts = new Map<string, {singles: number; pairs: number}>();
  for (const row of rows) {
    const code = row.concept.topic.chapter.code;
    const entry = counts.get(code) ?? {singles: 0, pairs: 0};
    if (row.type === QType.MATCH) entry.pairs += 1;
    else entry.singles += 1;
    counts.set(code, entry);
  }
  return counts;
}

async function chapterOfConcept(context: StudentContext): Promise<Map<string, string>> {
  const concepts = await prisma.concept.findMany({
    where: {versionId: context.versionId, topic: {chapter: {subjectId: context.subjectId}}},
    select: {id: true, topic: {select: {chapter: {select: {code: true}}}}},
  });
  return new Map(concepts.map((concept) => [concept.id, concept.topic.chapter.code]));
}
