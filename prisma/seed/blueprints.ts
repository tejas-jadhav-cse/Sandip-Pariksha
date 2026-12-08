import type {Blueprint, BlueprintSection} from '../../lib/engine/blueprint';

/**
 * The two Std 12 blueprints, transcribed from the board's mark distribution
 * (spec §2.3 Science, §2.4 Commerce).
 *
 * These are the one piece of real syllabus data the seed carries, because the
 * paper engine cannot generate anything without them. They are still DATA:
 * the super admin edits the same matrix in the blueprint editor (M4) and the
 * engine reads it from `Blueprint.data`, never from this file.
 *
 * `matrix` values are MARKS in the board paper, before OR options.
 * `optionalMatrix` values are the extra marks a chapter supplies for Q7's
 * three spare questions and Q8's second options.
 */

const SECTIONS = (q8bLanguage: 'HTML' | 'JS'): BlueprintSection[] => [
  {code: 'Q1', type: 'FIB', marksEach: 1, count: 10},
  {code: 'Q2', type: 'TF', marksEach: 1, count: 10},
  {code: 'Q3', type: 'MCQ1', marksEach: 1, count: 10},
  {code: 'Q4', type: 'MCQ2', marksEach: 2, count: 10},
  {code: 'Q5', type: 'MCQ3', marksEach: 3, count: 2},
  // One displayed question, four pairs, one mark each (D-16).
  {code: 'Q6', type: 'MATCH', marksEach: 4, count: 1, pairs: 4},
  {code: 'Q7', type: 'SHORT', marksEach: 2, shown: 8, attempt: 5},
  {code: 'Q8A', type: 'CODE', marksEach: 5, options: 2, language: 'HTML'},
  {code: 'Q8B', type: 'CODE', marksEach: 5, options: 2, language: q8bLanguage},
];

/** XII Science — subject code 97 (spec §2.3). */
export const SCIENCE_BLUEPRINT: Blueprint = {
  durationMin: 150,
  totalMarks: 80,
  sections: SECTIONS('JS'),
  matrix: {
    'SCI-1': {Q1: 2, Q2: 1, Q3: 2, Q4: 6, Q5: 3, Q6: 1, Q7: 0, Q8A: 5, Q8B: 0},
    'SCI-2': {Q1: 2, Q2: 1, Q3: 2, Q4: 2, Q5: 0, Q6: 1, Q7: 2, Q8A: 0, Q8B: 0},
    'SCI-3': {Q1: 2, Q2: 2, Q3: 1, Q4: 4, Q5: 0, Q6: 1, Q7: 0, Q8A: 0, Q8B: 5},
    'SCI-4': {Q1: 2, Q2: 1, Q3: 1, Q4: 2, Q5: 0, Q6: 0, Q7: 4, Q8A: 0, Q8B: 0},
    'SCI-5': {Q1: 1, Q2: 3, Q3: 3, Q4: 4, Q5: 3, Q6: 1, Q7: 0, Q8A: 0, Q8B: 0},
    'SCI-6': {Q1: 1, Q2: 2, Q3: 1, Q4: 2, Q5: 0, Q6: 0, Q7: 4, Q8A: 0, Q8B: 0},
  },
  optionalMatrix: {
    'SCI-1': {Q8A: 5},
    'SCI-2': {Q7: 2},
    'SCI-3': {Q8B: 5},
    'SCI-4': {Q7: 2},
    'SCI-6': {Q7: 2},
  },
};

/**
 * XII Commerce — subject code 99 (spec §2.4). Q8A and Q8B are both HTML here;
 * Commerce has no JavaScript programming question.
 */
export const COMMERCE_BLUEPRINT: Blueprint = {
  durationMin: 150,
  totalMarks: 80,
  sections: SECTIONS('HTML'),
  matrix: {
    'COM-1': {Q1: 2, Q2: 2, Q3: 1, Q4: 2, Q5: 3, Q6: 0, Q7: 0, Q8A: 5, Q8B: 5},
    'COM-2': {Q1: 4, Q2: 3, Q3: 4, Q4: 0, Q5: 3, Q6: 1, Q7: 0, Q8A: 0, Q8B: 0},
    'COM-3': {Q1: 1, Q2: 1, Q3: 0, Q4: 8, Q5: 0, Q6: 1, Q7: 4, Q8A: 0, Q8B: 0},
    'COM-4': {Q1: 1, Q2: 1, Q3: 1, Q4: 2, Q5: 0, Q6: 1, Q7: 4, Q8A: 0, Q8B: 0},
    'COM-5': {Q1: 1, Q2: 2, Q3: 1, Q4: 6, Q5: 0, Q6: 0, Q7: 0, Q8A: 0, Q8B: 0},
    'COM-6': {Q1: 1, Q2: 1, Q3: 3, Q4: 2, Q5: 0, Q6: 1, Q7: 2, Q8A: 0, Q8B: 0},
  },
  optionalMatrix: {
    'COM-1': {Q8A: 5, Q8B: 5},
    'COM-3': {Q7: 2},
    'COM-4': {Q7: 2},
    'COM-6': {Q7: 2},
  },
};

export const BLUEPRINTS: Record<string, Blueprint> = {
  SCI: SCIENCE_BLUEPRINT,
  COM: COMMERCE_BLUEPRINT,
};
