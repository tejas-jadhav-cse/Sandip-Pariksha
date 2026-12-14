import {AttemptStatus, PaperKind, QType} from '@prisma/client';
import {prisma} from '../prisma';
import {mistakeIds} from '../practice/verdicts';
import {getSetting} from '../settings';
import {chapterBoardMarks} from '../engine/blueprint';
import type {StudentContext} from '../attempts/context';
import {
  type Readiness,
  type ReadinessWeights,
  accuracyBand,
  chapterPriority,
  readinessScore,
} from './readiness';

/**
 * One student's numbers (spec §14.1, §14.2).
 *
 * Read by three screens — the student's own home and progress, and a
 * teacher's profile of them — so it is computed here once and shaped there.
 * They must agree: a student told 68 and a teacher told 71 about the same
 * week is worse than neither number existing.
 *
 * Everything leans on the `ConceptStat` and `TypeStat` roll-ups kept current
 * on submit, not on a scan of every response. A dashboard that reads a
 * hundred thousand rows is a dashboard nobody opens twice.
 */

export interface ConceptCell {
  id: string;
  code: string;
  name: string;
  /** 0–1, or null when never attempted. */
  accuracy: number | null;
  attempts: number;
  band: ReturnType<typeof accuracyBand>;
}

export interface ChapterMastery {
  id: string;
  code: string;
  number: number;
  name: string;
  boardMarks: number;
  /** 0–1 across every concept in the chapter that was attempted. */
  accuracy: number | null;
  conceptsTotal: number;
  conceptsAttempted: number;
  /** Concepts done, as the syllabus-progress bar draws it. */
  progress: number;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  concepts: ConceptCell[];
}

export interface TypeAccuracy {
  type: QType;
  /** Q1…Q8 as the board numbers them. */
  label: string;
  /** Marks won over marks offered, 0–1. */
  accuracy: number | null;
  attempts: number;
}

export interface AttemptRow {
  id: string;
  paperId: string;
  at: Date;
  paperTitle: string;
  kind: PaperKind;
  scoreAuto: number | null;
  scoreTotal: number | null;
  totalMarks: number;
  manualPending: boolean;
  warnings: number;
  liveExamId: string | null;
}

export interface WeakConcept {
  id: string;
  code: string;
  name: string;
  chapterName: string;
  accuracy: number;
}

export interface MistakeRow {
  questionId: string;
  /** Q1…Q8, so a student sees which section keeps costing them. */
  label: string;
  chapterName: string;
  conceptName: string;
  body: string;
  paperTitle: string;
}

export interface StudentAnalytics {
  readiness: Readiness;
  /** The readiness a week ago, for the "+6 since last week" line. */
  readinessLastWeek: number | null;
  chapters: ChapterMastery[];
  types: TypeAccuracy[];
  attempts: AttemptRow[];
  weak: WeakConcept[];
  fullMocks: {id: string; at: Date; title: string; score: number}[];
  mockAverage: number | null;
  conceptsTotal: number;
  conceptsAttempted: number;
  testsTaken: number;
  liveAttended: number;
  liveAllowed: number;
  integrityFlags: number;
  mistakes: number;
  recentMistakes: MistakeRow[];
}

/** Q1…Q8 in the board's order, which is how every screen lists them. */
const TYPE_ORDER: readonly {type: QType; label: string}[] = [
  {type: QType.FIB, label: 'Q1'},
  {type: QType.TF, label: 'Q2'},
  {type: QType.MCQ1, label: 'Q3'},
  {type: QType.MCQ2, label: 'Q4'},
  {type: QType.MCQ3, label: 'Q5'},
  {type: QType.MATCH, label: 'Q6'},
  {type: QType.SHORT, label: 'Q7'},
  {type: QType.CODE, label: 'Q8'},
];

export async function readinessWeights(): Promise<ReadinessWeights> {
  const [concepts, mocks, syllabus] = await Promise.all([
    getSetting('readiness.weightConcepts'),
    getSetting('readiness.weightMocks'),
    getSetting('readiness.weightSyllabus'),
  ]);
  return {concepts, mocks, syllabus};
}

export async function studentAnalytics(context: StudentContext): Promise<StudentAnalytics> {
  const userId = context.userId;

  const [chapterRows, conceptStats, typeStats, attempts, weights, flags, wrongIds] =
    await Promise.all([
      prisma.chapter.findMany({
        where: {versionId: context.versionId, streamId: context.streamId},
        orderBy: {number: 'asc'},
        select: {
          id: true,
          code: true,
          number: true,
          name: true,
          topics: {
            orderBy: {number: 'asc'},
            select: {
              concepts: {
                orderBy: {number: 'asc'},
                select: {id: true, code: true, name: true},
              },
            },
          },
        },
      }),
      prisma.conceptStat.findMany({
        where: {userId},
        select: {conceptId: true, attempts: true, correct: true, lastAt: true},
      }),
      prisma.typeStat.findMany({
        where: {userId},
        select: {qtype: true, attempts: true, correct: true, possible: true},
      }),
      prisma.attempt.findMany({
        where: {userId, status: AttemptStatus.SUBMITTED, isPreview: false},
        orderBy: {submittedAt: 'desc'},
        take: 50,
        select: {
          id: true,
          paperId: true,
          submittedAt: true,
          startedAt: true,
          scoreAuto: true,
          scoreTotal: true,
          manualPending: true,
          liveExamId: true,
          paper: {select: {title: true, kind: true, totalMarks: true}},
          prunedEvents: true,
          prunedWarnings: true,
          _count: {select: {events: true}},
        },
      }),
      readinessWeights(),
      prisma.integrityEvent.count({
        where: {attempt: {userId}, countsAsWarning: true},
      }),
      // Practice sessions and submitted papers, latest word wins (v2 §4).
      mistakeIds(userId),
    ]);

  // The latest few, for the card on /s/progress. The full list is
  // /s/bookmarks.
  const recentWrong = await prisma.question.findMany({
    where: {id: {in: wrongIds.slice(0, 4)}},
    select: {
      id: true,
      type: true,
      body: true,
      concept: {select: {name: true, topic: {select: {chapter: {select: {name: true}}}}}},
    },
  });
  const mistakes = wrongIds.length;

  const statByConcept = new Map(conceptStats.map((row) => [row.conceptId, row]));

  const chapters: ChapterMastery[] = chapterRows.map((chapter) => {
    const concepts = chapter.topics.flatMap((topic) => topic.concepts);
    const boardMarks = chapterBoardMarks(context.blueprint, chapter.code);

    let attemptsSum = 0;
    let correctSum = 0;
    let attempted = 0;

    const cells: ConceptCell[] = concepts.map((concept) => {
      const stat = statByConcept.get(concept.id);
      const accuracy = stat && stat.attempts > 0 ? stat.correct / stat.attempts : null;
      if (stat && stat.attempts > 0) {
        attemptsSum += stat.attempts;
        correctSum += stat.correct;
        attempted += 1;
      }
      return {
        id: concept.id,
        code: concept.code,
        name: concept.name,
        accuracy,
        attempts: stat?.attempts ?? 0,
        band: accuracyBand(accuracy),
      };
    });

    const accuracy = attemptsSum > 0 ? correctSum / attemptsSum : null;

    return {
      id: chapter.id,
      code: chapter.code,
      number: chapter.number,
      name: chapter.name,
      boardMarks,
      accuracy,
      conceptsTotal: concepts.length,
      conceptsAttempted: attempted,
      progress: concepts.length > 0 ? attempted / concepts.length : 0,
      priority: chapterPriority(accuracy ?? 0, boardMarks),
      concepts: cells,
    };
  });

  const statByType = new Map(typeStats.map((row) => [row.qtype, row]));
  const types: TypeAccuracy[] = TYPE_ORDER.map(({type, label}) => {
    const stat = statByType.get(type);
    return {
      type,
      label,
      accuracy: stat && stat.possible > 0 ? stat.correct / stat.possible : null,
      attempts: stat?.attempts ?? 0,
    };
  });

  const rows: AttemptRow[] = attempts.map((attempt) => ({
    id: attempt.id,
    paperId: attempt.paperId,
    at: attempt.submittedAt ?? attempt.startedAt,
    paperTitle: attempt.paper.title,
    kind: attempt.paper.kind,
    scoreAuto: attempt.scoreAuto,
    scoreTotal: attempt.scoreTotal,
    totalMarks: attempt.paper.totalMarks,
    manualPending: attempt.manualPending,
    // Events past the retention period are counted on the attempt (v2 §7).
    warnings: attempt._count.events + attempt.prunedEvents,
    liveExamId: attempt.liveExamId,
  }));

  const fullMocks = rows
    .filter((row) => row.kind === PaperKind.FULL_MOCK && row.scoreTotal !== null)
    .map((row) => ({id: row.id, at: row.at, title: row.paperTitle, score: row.scoreTotal!}));

  const conceptsTotal = chapters.reduce((sum, chapter) => sum + chapter.conceptsTotal, 0);
  const conceptsAttempted = chapters.reduce((sum, chapter) => sum + chapter.conceptsAttempted, 0);

  const readiness = readinessScore({
    blueprint: context.blueprint,
    chapters: chapters
      .filter((chapter) => chapter.accuracy !== null)
      .map((chapter) => ({chapterCode: chapter.code, accuracy: chapter.accuracy!})),
    recentMocks: fullMocks.map((mock) => mock.score),
    conceptsAttempted,
    conceptsTotal,
    weights,
  });

  // Last week's score, recomputed from the mocks that existed then. The
  // concept and syllabus terms are not history — the roll-ups hold one
  // number per concept — so this moves only with mock scores, which is the
  // honest version of "+6 since last week" rather than an invented one.
  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const olderMocks = fullMocks.filter((mock) => mock.at.getTime() < weekAgo);
  const readinessLastWeek =
    olderMocks.length > 0
      ? readinessScore({
          blueprint: context.blueprint,
          chapters: chapters
            .filter((chapter) => chapter.accuracy !== null)
            .map((chapter) => ({chapterCode: chapter.code, accuracy: chapter.accuracy!})),
          recentMocks: olderMocks.map((mock) => mock.score),
          conceptsAttempted,
          conceptsTotal,
          weights,
        }).score
      : null;

  const weak: WeakConcept[] = chapters
    .flatMap((chapter) =>
      chapter.concepts
        .filter((concept) => concept.accuracy !== null && concept.attempts >= 2)
        .map((concept) => ({
          id: concept.id,
          code: concept.code,
          name: concept.name,
          chapterName: chapter.name,
          accuracy: concept.accuracy!,
        })),
    )
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, 4);

  const live = rows.filter((row) => row.liveExamId !== null);
  const liveAllowed = await prisma.liveExam.count({
    where: {
      state: 'ENDED',
      batchIds: {
        hasSome: (
          await prisma.batchStudent.findMany({
            where: {studentId: userId},
            select: {batchId: true},
          })
        ).map((row) => row.batchId),
      },
    },
  });

  const scoredMocks = fullMocks.slice(0, 3);

  return {
    readiness,
    readinessLastWeek,
    chapters,
    types,
    attempts: rows,
    weak,
    fullMocks: fullMocks.slice(0, 6).reverse(),
    mockAverage:
      scoredMocks.length > 0
        ? scoredMocks.reduce((sum, mock) => sum + mock.score, 0) / scoredMocks.length
        : null,
    conceptsTotal,
    conceptsAttempted,
    testsTaken: rows.length,
    liveAttended: live.length,
    liveAllowed: Math.max(liveAllowed, live.length),
    integrityFlags: flags + attempts.reduce((total, row) => total + row.prunedWarnings, 0),
    mistakes,
    recentMistakes: wrongIds.slice(0, 4).flatMap((id) => {
      const row = recentWrong.find((question) => question.id === id);
      if (!row) return [];
      return [
        {
          questionId: row.id,
          label: TYPE_ORDER.find((entry) => entry.type === row.type)?.label ?? '',
          chapterName: row.concept.topic.chapter.name,
          conceptName: row.concept.name,
          body: row.body,
          paperTitle: '',
        },
      ];
    }),
  };
}
