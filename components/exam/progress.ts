import type {SectionCode} from '@/lib/engine/blueprint';
import {type ExamAnswer, isAnswered} from './types';

/**
 * What a paper still needs, counted against what is REQUIRED rather than what
 * is printed (spec §2.1, UI review 19 Dec 2026).
 *
 * Q7 prints eight and counts any five; each Q8 part prints two OR options and
 * counts one. Counting the printed questions told a student with a complete
 * paper that "5 questions have no answer in them" — the three spare Q7s and
 * the two OR options they rightly left alone.
 */

interface SectionLike {
  code: SectionCode;
  questions: readonly {questionId: string}[];
}

/** Answers a section needs: all of them, except Q7 (any N) and Q8 (one per part). */
export function requiredIn(section: SectionLike, shortAttempt: number): number {
  const shown = section.questions.length;
  if (section.code === 'Q7') return Math.min(Math.max(0, shortAttempt), shown);
  if (section.code === 'Q8A' || section.code === 'Q8B') return shown > 0 ? 1 : 0;
  return shown;
}

export interface SectionTally {
  code: SectionCode;
  answered: number;
  required: number;
  /** Required answers still missing. */
  missing: number;
  /** Of the missing: how many could come from questions already opened. */
  missingVisited: number;
  missingNotVisited: number;
  /** Blank questions beyond what is required: the spare Q7s, the unused OR. */
  optionalBlank: number;
  marked: number;
}

const answeredIn = (answers: Record<string, ExamAnswer>, id: string) =>
  isAnswered(answers[id] ?? {kind: 'none'});

export function tallySection(
  section: SectionLike,
  answers: Record<string, ExamAnswer>,
  marked: Record<string, boolean>,
  visited: Record<string, boolean>,
  shortAttempt: number,
): SectionTally {
  const ids = section.questions.map((question) => question.questionId);
  const answered = ids.filter((id) => answeredIn(answers, id)).length;
  const required = requiredIn(section, shortAttempt);
  const missing = Math.max(0, required - answered);
  const blank = ids.length - answered;
  // A blank question the student has seen counts as "not answered" before an
  // unseen one does: they know about it.
  const seenBlank = ids.filter(
    (id) => !answeredIn(answers, id) && (visited[id] || marked[id]),
  ).length;
  const missingVisited = Math.min(missing, seenBlank);

  return {
    code: section.code,
    answered,
    required,
    missing,
    missingVisited,
    missingNotVisited: missing - missingVisited,
    optionalBlank: Math.max(0, blank - missing),
    marked: ids.filter((id) => marked[id]).length,
  };
}

export interface PaperTally {
  sections: SectionTally[];
  answered: number;
  required: number;
  missing: number;
  /** "Not answered" on the palette's whole-paper line: missing and seen. */
  notAnswered: number;
  /** "Not visited" on the same line: missing and never opened. */
  notVisited: number;
  optionalBlank: number;
  marked: number;
}

export function tallyPaper(
  sections: readonly SectionLike[],
  answers: Record<string, ExamAnswer>,
  marked: Record<string, boolean>,
  visited: Record<string, boolean>,
  shortAttempt: number,
): PaperTally {
  const rows = sections.map((section) =>
    tallySection(section, answers, marked, visited, shortAttempt),
  );
  const sum = (pick: (row: SectionTally) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  return {
    sections: rows,
    answered: sum((row) => row.answered),
    required: sum((row) => row.required),
    missing: sum((row) => row.missing),
    notAnswered: sum((row) => row.missingVisited),
    notVisited: sum((row) => row.missingNotVisited),
    optionalBlank: sum((row) => row.optionalBlank),
    marked: sum((row) => row.marked),
  };
}

/**
 * A question's number on the screen (spec §2.1): 1, 2, 3 … in a section, and
 * Q8's parts as 8A and 8B. A Q8 part with two OR options numbers them, so the
 * palette never shows two identical "8A" buttons: `short` is "8A-1" / "8A-2",
 * `number` is "8A" and `option` is 1 or 2.
 */
export function questionLabel(
  code: SectionCode,
  index: number,
  optionsInPart: number,
): {number: string; option: number | null; short: string} {
  if (code === 'Q8A' || code === 'Q8B') {
    const number = code.slice(1);
    if (optionsInPart <= 1) return {number, option: null, short: number};
    return {number, option: index + 1, short: `${number}-${index + 1}`};
  }
  const number = String(index + 1);
  return {number, option: null, short: number};
}
