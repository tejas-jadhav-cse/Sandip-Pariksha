/**
 * Q6 — "match the following" (spec §2.1, DECISIONS.md D-16).
 *
 * The bank stores ONE PAIR per question row: `body` is the left item,
 * `answerKey` is its right item, `options.distractors` are the wrong
 * right-column items that pair brings with it, and it is worth 1 mark.
 *
 * The board's paper shows a SINGLE Q6 question built from four such pairs —
 * one per chapter, exactly as the blueprint's Q6 column says — with one extra
 * item in the right column, so four left items face five right items and the
 * last pair cannot be got by elimination.
 *
 * Pure: picking and assembling only. Reading the bank is the caller's job.
 */
import type {Blueprint} from './blueprint';
import {type Rng, pick, shuffle} from './random';

/** One bank row, already read out of the database. */
export interface MatchPairItem {
  questionId: string;
  /** Left column text — the question's `body`. */
  left: string;
  /** Right column text — the question's `answerKey`. */
  right: string;
  /** Wrong right-column items this pair offers, from `options.distractors`. */
  distractors: string[];
}

export interface AssembledMatch {
  /** Left items in display order, each with the index of its right item. */
  pairs: {questionId: string; left: string; answerIndex: number}[];
  /** The right column as shown: one item per pair plus the extra distractors. */
  rightColumn: string[];
  /** Right-column indexes that answer nothing. */
  distractorIndexes: number[];
  /** Total marks — one per pair (spec §9.2). */
  marks: number;
}

/** How many spare items the right column carries beyond the pairs. */
export const EXTRA_RIGHT_ITEMS = 1;

export interface ShortCell {
  chapterCode: string;
  section: 'Q6';
  need: number;
  have: number;
}

export type MatchSelection =
  {ok: true; pairs: MatchPairItem[]} | {ok: false; shortCells: ShortCell[]};

/**
 * Picks the Q6 pairs a paper needs: the blueprint's Q6 column says how many
 * pairs each chapter contributes (1 mark = 1 pair), and they come from that
 * chapter's pool.
 *
 * Returns the short cells rather than a smaller question — spec §8.1 is
 * explicit that a paper is never silently reduced.
 */
export function selectMatchPairs(
  blueprint: Blueprint,
  poolByChapter: Record<string, MatchPairItem[]>,
  rng: Rng,
): MatchSelection {
  const pairs: MatchPairItem[] = [];
  const shortCells: ShortCell[] = [];

  for (const [chapterCode, row] of Object.entries(blueprint.matrix)) {
    // A Q6 cell counts pairs, not marks-worth-of-questions.
    const need = row.Q6 ?? 0;
    if (need <= 0) continue;

    const pool = poolByChapter[chapterCode] ?? [];
    if (pool.length < need) {
      shortCells.push({chapterCode, section: 'Q6', need, have: pool.length});
      continue;
    }
    pairs.push(...pick(pool, need, rng));
  }

  if (shortCells.length > 0) return {ok: false, shortCells};
  return {ok: true, pairs};
}

/**
 * Builds the single displayed Q6 from the chosen pairs.
 *
 * Both columns are shuffled independently, so a left item's position says
 * nothing about where its answer sits. Extra right-column items are drawn from
 * the pairs' own distractors, and never from another pair's correct answer —
 * two left items must never share a right item.
 */
export function assembleMatchQuestion(
  pairs: readonly MatchPairItem[],
  rng: Rng,
  extraRightItems = EXTRA_RIGHT_ITEMS,
): AssembledMatch {
  const answers = new Set(pairs.map((p) => p.right));

  const candidates = [...new Set(pairs.flatMap((p) => p.distractors))].filter(
    (text) => !answers.has(text),
  );
  const extras = pick(candidates, extraRightItems, rng);

  const rightColumn = shuffle([...pairs.map((p) => p.right), ...extras], rng);
  const indexOfRight = new Map(rightColumn.map((text, index) => [text, index] as const));

  const displayPairs = shuffle(pairs, rng).map((pair) => ({
    questionId: pair.questionId,
    left: pair.left,
    answerIndex: indexOfRight.get(pair.right)!,
  }));

  const distractorIndexes = rightColumn
    .map((text, index) => (answers.has(text) ? -1 : index))
    .filter((index) => index >= 0);

  return {
    pairs: displayPairs,
    rightColumn,
    distractorIndexes,
    marks: pairs.length,
  };
}
