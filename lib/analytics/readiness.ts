import {chapterBoardMarks, type Blueprint} from '../engine/blueprint';

/**
 * The readiness score (spec §9.4).
 *
 *   0.6 × weighted concept accuracy
 * + 0.3 × (average of the last three full mocks, as a percentage of 80)
 * + 0.1 × syllabus attempted
 *
 * Pure, so the weights can be moved in Settings and the formula still has one
 * definition and one set of tests. Everything it takes is already counted
 * somewhere else; nothing here reads the database.
 *
 * What the weighting is for: a chapter worth twenty marks in the board paper
 * should move this number more than one worth ten. A student at 90% on SEO
 * and 40% on PHP is not "65% ready" — PHP is fifteen marks and SEO is ten.
 */

export interface ReadinessWeights {
  concepts: number;
  mocks: number;
  syllabus: number;
}

export const DEFAULT_READINESS_WEIGHTS: ReadinessWeights = {
  concepts: 0.6,
  mocks: 0.3,
  syllabus: 0.1,
};

export interface ChapterAccuracy {
  chapterCode: string;
  /** 0–1. Chapters never attempted are left out by the caller. */
  accuracy: number;
}

export interface ReadinessInput {
  blueprint: Blueprint;
  /** One entry per chapter the student has answered anything in. */
  chapters: readonly ChapterAccuracy[];
  /** Totals out of 80 for the last three FULL_MOCKs, newest first. */
  recentMocks: readonly number[];
  conceptsAttempted: number;
  conceptsTotal: number;
  weights?: ReadinessWeights;
}

export interface Readiness {
  /** 0–100, rounded. */
  score: number;
  conceptAccuracy: number;
  mockAverage: number;
  syllabusAttempted: number;
}

export function readinessScore(input: ReadinessInput): Readiness {
  const weights = input.weights ?? DEFAULT_READINESS_WEIGHTS;

  // --- Weighted concept accuracy -----------------------------------------
  //
  // The weight is the chapter's own board marks, and the divisor is the
  // marks of the chapters the student has actually attempted. A student who
  // has done one chapter well is at 100% of what they have tried; the
  // syllabus term below is what notices they have only tried one.
  let weighted = 0;
  let weightTotal = 0;
  for (const chapter of input.chapters) {
    const marks = chapterBoardMarks(input.blueprint, chapter.chapterCode);
    if (marks <= 0) continue;
    weighted += clamp01(chapter.accuracy) * marks;
    weightTotal += marks;
  }
  const conceptAccuracy = weightTotal > 0 ? (weighted / weightTotal) * 100 : 0;

  // --- Full mocks ---------------------------------------------------------
  const mocks = input.recentMocks.slice(0, 3);
  const totalMarks = input.blueprint.totalMarks || 80;
  const mockAverage =
    mocks.length > 0
      ? (mocks.reduce((sum, score) => sum + score, 0) / mocks.length / totalMarks) * 100
      : 0;

  // --- Syllabus -----------------------------------------------------------
  const syllabusAttempted =
    input.conceptsTotal > 0 ? (input.conceptsAttempted / input.conceptsTotal) * 100 : 0;

  const score =
    weights.concepts * conceptAccuracy +
    weights.mocks * mockAverage +
    weights.syllabus * syllabusAttempted;

  return {
    score: Math.max(0, Math.min(100, Math.round(score))),
    conceptAccuracy: round1(conceptAccuracy),
    mockAverage: round1(mockAverage),
    syllabusAttempted: round1(syllabusAttempted),
  };
}

/**
 * How urgently a chapter needs work: its accuracy against what it is worth.
 *
 * Shown as the "Priority" column on /s/progress. A weak chapter worth twenty
 * marks is High; the same accuracy in a ten-mark chapter is not.
 */
export function chapterPriority(accuracy: number, boardMarks: number): 'HIGH' | 'MEDIUM' | 'LOW' {
  const gap = (1 - clamp01(accuracy)) * boardMarks;
  if (gap >= 7) return 'HIGH';
  if (gap >= 3.5) return 'MEDIUM';
  return 'LOW';
}

/** The design's three bands for an accuracy bar or a heat-map cell. */
export function accuracyBand(accuracy: number | null): 'none' | 'low' | 'mid' | 'high' {
  if (accuracy === null) return 'none';
  if (accuracy >= 0.7) return 'high';
  if (accuracy >= 0.5) return 'mid';
  return 'low';
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
