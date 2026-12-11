import {AttemptStatus, PaperKind, PubStatus, QType} from '@prisma/client';
import type {CurrentUser} from '../auth/current-user';
import {CHAPTER_TEST_MATCH} from '../engine/paper';
import {prisma} from '../prisma';
import {type StudentContext} from './context';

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
  descriptionKey: 'mistakes' | 'chapterTest' | 'fullMock';
  descriptionValues: Record<string, string | number>;
  marks: number;
  /** Where a card is measured in questions rather than marks, as mistakes is. */
  questionCount: number | null;
  durationMin: number | null;
  /** 0–100 where there is history, else null. */
  accuracyPercent: number | null;
  bestMarks: number | null;
  examScreen: boolean;
}

export interface Catalogue {
  practice: CatalogueCard[];
  mocks: CatalogueCard[];
  mistakeCount: number;
}

export async function practiceCatalogue(
  user: CurrentUser,
  context: StudentContext,
): Promise<Catalogue> {
  const [stats, bestMock, wrongCount] = await Promise.all([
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
    countMistakes(user.id),
  ]);

  const [conceptChapter, matchPairs] = await Promise.all([
    chapterOfConcept(context),
    countMatchPairs(context),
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

  if (wrongCount > 0) {
    practice.push({
      id: 'mistakes',
      kind: PaperKind.PRACTICE,
      title: 'My mistakes',
      descriptionKey: 'mistakes',
      descriptionValues: {count: wrongCount},
      // A mistakes run is however many marks the questions happen to carry,
      // which is not known until it is drawn — so it is counted, not weighed.
      marks: 0,
      questionCount: wrongCount,
      durationMin: null,
      accuracyPercent: null,
      bestMarks: null,
      examScreen: false,
    });
  }

  for (const chapter of context.chapters) {
    const [attempts, correct] = byChapter.get(chapter.code) ?? [0, 0];
    practice.push({
      id: `chapter:${chapter.code}`,
      kind: PaperKind.CHAPTER,
      title: `${chapter.number} ${chapter.name}`,
      descriptionKey: 'chapterTest',
      descriptionValues: {},
      marks: objectiveMarks(context, chapter.code, matchPairs.get(chapter.code) ?? 0),
      questionCount: null,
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
        title: `Full mock · ${context.streamName}`,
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
    mistakeCount: wrongCount,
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

async function chapterOfConcept(context: StudentContext): Promise<Map<string, string>> {
  const concepts = await prisma.concept.findMany({
    where: {versionId: context.versionId, topic: {chapter: {subjectId: context.subjectId}}},
    select: {id: true, topic: {select: {chapter: {select: {code: true}}}}},
  });
  return new Map(concepts.map((concept) => [concept.id, concept.topic.chapter.code]));
}

/** Questions whose latest answer was wrong — the same rule the paper uses. */
async function countMistakes(userId: string): Promise<number> {
  const responses = await prisma.response.findMany({
    where: {attempt: {userId}, isCorrect: {not: null}},
    orderBy: {attempt: {startedAt: 'desc'}},
    select: {questionId: true, isCorrect: true},
  });

  const latest = new Map<string, boolean>();
  for (const response of responses) {
    if (!latest.has(response.questionId)) latest.set(response.questionId, response.isCorrect!);
  }
  return [...latest.values()].filter((correct) => !correct).length;
}
