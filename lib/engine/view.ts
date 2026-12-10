/**
 * What a paper looks like to one student, and how their answers get back to
 * canonical form (spec §8.2, §8.3).
 *
 * Nothing about the display order is stored. `Attempt.shuffleSeed` is the one
 * number kept, and everything — which question comes first in Q3, which letter
 * each option is under, which way round the Q6 right column reads — is derived
 * from it. A student who reconnects sees the same paper; faculty reviewing an
 * answer afterwards see exactly what was on the screen; and there is no second
 * copy of the order to drift out of step with the first.
 *
 * Each part of the paper gets its own generator (`streamRng`), keyed by the
 * section code or the question id. That is what makes a single question's
 * option order recomputable on its own when one answer arrives, rather than
 * having to rebuild the paper to understand "the student picked option 2".
 *
 * Pure. Reading the bank and writing the response are the caller's job.
 */
import type {QuestionTypeCode} from '../questions/definition';
import {SECTION_CODES, type SectionCode} from './blueprint';
import {type MatchPairItem, assembleMatchQuestion} from './match';
import {shuffle, streamRng} from './random';

/** A row of `PaperItem`, as stored. */
export interface PaperItemRef {
  section: SectionCode;
  position: number;
  questionId: string;
  orGroup: number | null;
}

/** A bank question. Carries no answer except a Q6 pair's right item. */
export interface ViewableQuestion {
  id: string;
  type: QuestionTypeCode;
  body: string;
  marks: number;
  codeLanguage: string | null;
  /** MCQ: the options in canonical order. MATCH: `{distractors}`. Else null. */
  options: string[] | {distractors: string[]} | null;
  /** Q6 only: the right item this pair answers to. Never sent to a student. */
  matchRight?: string | null;
}

export interface ViewMatchPair {
  questionId: string;
  left: string;
  marks: number;
}

export interface ViewQuestion {
  /** The bank question. For Q6 this is the first pair shown — see `pairs`. */
  questionId: string;
  section: SectionCode;
  /** 1-based, as printed on the screen after shuffling. */
  number: number;
  type: QuestionTypeCode;
  body: string;
  marks: number;
  codeLanguage: string | null;
  orGroup: number | null;
  /** MCQ options in display order. Null for every other type. */
  options: string[] | null;
  /** Q6 only: the left items, each its own bank item and its own mark (D-16). */
  pairs?: ViewMatchPair[];
  /** Q6 only: the shared right column, one longer than the pairs. */
  rightColumn?: string[];
}

export interface ViewSection {
  code: SectionCode;
  questions: ViewQuestion[];
}

/** The MCQ options, or null for a type that has none. */
export function choiceOptions(question: ViewableQuestion): string[] | null {
  return Array.isArray(question.options) ? question.options : null;
}

/** The spare right-column items a Q6 pair brings with it. */
export function pairDistractors(question: ViewableQuestion): string[] {
  const options = question.options;
  if (!options || Array.isArray(options)) return [];
  return options.distractors;
}

/**
 * Display order of one question's options: `order[display] = canonical`.
 *
 * Derived from the attempt's seed and the question's id, so it does not depend
 * on the paper around it.
 */
export function optionOrder(seed: number, questionId: string, count: number): number[] {
  if (count <= 0) return [];
  const canonical = Array.from({length: count}, (_, index) => index);
  return shuffle(canonical, streamRng(seed, `option:${questionId}`));
}

/** Turns the indexes the screen sent into the ones the bank means. */
export function toCanonicalIndexes(order: readonly number[], display: readonly number[]): number[] {
  return display
    .map((index) => order[index])
    .filter((index): index is number => index !== undefined)
    .sort((a, b) => a - b);
}

/** The single-index form, for Q3. */
export function toCanonicalIndex(order: readonly number[], display: number): number | null {
  return order[display] ?? null;
}

/**
 * The way back: what the screen should tick to show a stored answer.
 *
 * The exam screen reloads — a refresh, a reconnect, a student coming back to
 * question 4 after question 9 — and every time it has to put the saved answer
 * back under the option the student actually clicked. The answer is stored
 * canonically, so that is this inverse (spec §8.2).
 */
export function toDisplayIndexes(order: readonly number[], canonical: readonly number[]): number[] {
  return canonical
    .map((index) => order.indexOf(index))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b);
}

/** The single-index form, for Q3. */
export function toDisplayIndex(order: readonly number[], canonical: number): number | null {
  const at = order.indexOf(canonical);
  return at >= 0 ? at : null;
}

function matchPairsOf(
  items: readonly PaperItemRef[],
  bank: Map<string, ViewableQuestion>,
): (MatchPairItem & {marks: number})[] {
  return items.flatMap((item) => {
    const question = bank.get(item.questionId);
    if (!question) return [];
    return [
      {
        questionId: question.id,
        left: question.body,
        right: question.matchRight ?? '',
        distractors: pairDistractors(question),
        marks: question.marks,
      },
    ];
  });
}

/**
 * The Q6 right column, in display order.
 *
 * Exported on its own because saving an answer needs it and nothing else: the
 * screen sends "pair 2 points at right-column entry 4", and the server has to
 * turn 4 back into the text before it can be compared with the key.
 */
export function matchRightColumn(
  seed: number,
  items: readonly PaperItemRef[],
  questions: readonly ViewableQuestion[],
): string[] {
  const bank = new Map(questions.map((question) => [question.id, question]));
  const pairs = matchPairsOf(ordered(items), bank);
  if (pairs.length === 0) return [];
  return assembleMatchQuestion(pairs, streamRng(seed, 'section:Q6')).rightColumn;
}

function ordered(items: readonly PaperItemRef[]): PaperItemRef[] {
  return [...items].sort((a, b) => a.position - b.position);
}

/**
 * Builds the whole paper as the student sees it.
 *
 * Section order is the board's and never moves (Q1 → Q8B). Inside a section
 * the questions are shuffled, and so are the options of every MCQ. Q6's four
 * pairs collapse into the one question the board prints.
 */
export function buildPaperView(
  seed: number,
  items: readonly PaperItemRef[],
  questions: readonly ViewableQuestion[],
): ViewSection[] {
  const bank = new Map(questions.map((question) => [question.id, question]));

  const bySection = new Map<SectionCode, PaperItemRef[]>();
  for (const item of ordered(items)) {
    const list = bySection.get(item.section) ?? [];
    list.push(item);
    bySection.set(item.section, list);
  }

  const sections: ViewSection[] = [];

  // Q1 → Q8B, whatever order the rows came back in. The board's section order
  // is the paper, and a student who meets Q4 first is sitting a different one.
  for (const code of SECTION_CODES) {
    const sectionItems = bySection.get(code);
    if (!sectionItems || sectionItems.length === 0) continue;

    if (code === 'Q6') {
      const question = assembledMatch(seed, sectionItems, bank);
      if (question) sections.push({code, questions: [question]});
      continue;
    }

    // Q8's OR options must stay side by side: shuffling them apart would put
    // "option 1" and "option 2" of the same part in different places.
    const shown = code.startsWith('Q8')
      ? sectionItems
      : shuffle(sectionItems, streamRng(seed, `section:${code}`));

    sections.push({
      code,
      questions: shown.flatMap((item, index) => {
        const question = plainQuestion(seed, item, bank, index + 1);
        return question ? [question] : [];
      }),
    });
  }

  return sections;
}

function plainQuestion(
  seed: number,
  item: PaperItemRef,
  bank: Map<string, ViewableQuestion>,
  number: number,
): ViewQuestion | null {
  const question = bank.get(item.questionId);
  if (!question) return null;

  const canonical = choiceOptions(question);
  const order = canonical ? optionOrder(seed, question.id, canonical.length) : [];

  return {
    questionId: question.id,
    section: item.section,
    number,
    type: question.type,
    body: question.body,
    marks: question.marks,
    codeLanguage: question.codeLanguage,
    orGroup: item.orGroup,
    options: canonical ? order.map((index) => canonical[index]!) : null,
  };
}

function assembledMatch(
  seed: number,
  items: readonly PaperItemRef[],
  bank: Map<string, ViewableQuestion>,
): ViewQuestion | null {
  const pairs = matchPairsOf(items, bank);
  if (pairs.length === 0) return null;

  const assembled = assembleMatchQuestion(pairs, streamRng(seed, 'section:Q6'));
  const marksOf = new Map(pairs.map((pair) => [pair.questionId, pair.marks]));

  return {
    questionId: assembled.pairs[0]?.questionId ?? '',
    section: 'Q6',
    number: 1,
    type: 'MATCH',
    body: '',
    marks: assembled.marks,
    codeLanguage: null,
    orGroup: null,
    options: null,
    pairs: assembled.pairs.map((pair) => ({
      questionId: pair.questionId,
      left: pair.left,
      marks: marksOf.get(pair.questionId) ?? 1,
    })),
    rightColumn: assembled.rightColumn,
  };
}
