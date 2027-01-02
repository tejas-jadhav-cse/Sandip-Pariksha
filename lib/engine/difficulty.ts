import {type Rng, shuffle} from './random';

/**
 * The difficulty mix of a generated paper: what share of its questions is
 * easy, medium and hard (D-171).
 *
 * Pure, and shared by the browser and the server: the form that says "about
 * 17 easy questions" counts them with the function the generator aims at.
 */
export const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** Whole percentages that add up to 100. */
export type DifficultyMix = Record<Difficulty, number>;
/** Questions at each level. */
export type DifficultyCounts = Record<Difficulty, number>;

export const DEFAULT_MIX: DifficultyMix = {EASY: 30, MEDIUM: 50, HARD: 20};

export function noQuestions(): DifficultyCounts {
  return {EASY: 0, MEDIUM: 0, HARD: 0};
}

export function isMix(value: unknown): value is DifficultyMix {
  if (typeof value !== 'object' || value === null) return false;
  const mix = value as Record<string, unknown>;
  return (
    DIFFICULTIES.every((level) => {
      const share = mix[level];
      return Number.isInteger(share) && (share as number) >= 0 && (share as number) <= 100;
    }) && DIFFICULTIES.reduce((total, level) => total + (mix[level] as number), 0) === 100
  );
}

export function sameMix(a: DifficultyMix | null, b: DifficultyMix | null): boolean {
  if (!a || !b) return a === b;
  return DIFFICULTIES.every((level) => a[level] === b[level]);
}

/**
 * `total` questions split by the mix, as whole numbers that add up to `total`:
 * everyone gets the whole part of their share, and the questions left over go
 * to the largest remainders.
 */
export function questionsPerLevel(total: number, mix: DifficultyMix): DifficultyCounts {
  const counts = noQuestions();
  for (const level of DIFFICULTIES) counts[level] = Math.floor((total * mix[level]) / 100);

  let left = total - DIFFICULTIES.reduce((sum, level) => sum + counts[level], 0);
  const byRemainder = [...DIFFICULTIES].sort(
    (a, b) => ((total * mix[b]) % 100) - ((total * mix[a]) % 100),
  );
  for (const level of byRemainder) {
    if (left <= 0) break;
    counts[level] += 1;
    left -= 1;
  }
  return counts;
}

/**
 * The mix as it is being typed: the shares, and which of them the person has
 * set, most recent last.
 */
export interface MixDraft {
  mix: DifficultyMix;
  set: Difficulty[];
}

/**
 * One share changed, and the others made to fit.
 *
 * The first one set leaves the rest to be split evenly between the other two
 * (30 easy → 35 and 35). Once a second is set the third is simply what
 * remains. After that the two set last are kept and the other one gives way,
 * so the total is always 100 and never needs correcting by hand.
 */
export function setShare(draft: MixDraft, level: Difficulty, value: number): MixDraft {
  const share = Math.min(100, Math.max(0, Math.round(value)));
  const kept = draft.set.filter((entry) => entry !== level).at(-1);
  const others = DIFFICULTIES.filter((entry) => entry !== level);
  const rest = 100 - share;
  const mix = {...draft.mix, [level]: share};

  if (kept) {
    const last = others.find((entry) => entry !== kept)!;
    mix[kept] = Math.min(draft.mix[kept], rest);
    mix[last] = rest - mix[kept];
    return {mix, set: [kept, level]};
  }

  mix[others[0]!] = Math.ceil(rest / 2);
  mix[others[1]!] = Math.floor(rest / 2);
  return {mix, set: [level]};
}

/** One blueprint cell, as the planner sees it. */
export interface PlanCell {
  /** Cells that draw on the same questions share a pool (Commerce's Q8A and Q8B). */
  pool: string;
  section: string;
  need: number;
}

/**
 * How many questions of each level every cell should take, so that the whole
 * paper comes as close to the mix as the bank allows.
 *
 * The cells are fixed first — chapter and section decide the board's pattern,
 * and difficulty never breaks it. Each section is given its own share of the
 * mix, so the hard questions are not all in Q8; where a cell has too few of a
 * level, others make up for it, one question at a time, until the paper is on
 * the mix or nothing more can be exchanged.
 *
 * Cells are taken in a random order, so which chapter gives the hard question
 * changes from draw to draw: on a small bank that is most of what makes a
 * second paper a different one.
 *
 * The caller has already checked that every pool can fill its cells.
 */
export function planDifficulty(
  cells: readonly PlanCell[],
  stock: ReadonlyMap<string, DifficultyCounts>,
  mix: DifficultyMix,
  rng: Rng,
): DifficultyCounts[] {
  const order = shuffle(
    cells.map((_cell, index) => index),
    rng,
  );
  const free = new Map([...stock].map(([key, counts]) => [key, {...counts}]));
  const plan = cells.map(() => noQuestions());
  const placed = noQuestions();
  let asked = 0;

  const take = (index: number, level: Difficulty, by: 1 | -1) => {
    plan[index]![level] += by;
    placed[level] += by;
    free.get(cells[index]!.pool)![level] -= by;
  };

  const sections = [...new Set(cells.map((cell) => cell.section))];
  for (const section of sections) {
    const mine = order.filter((index) => cells[index]!.section === section);
    asked += mine.reduce((total, index) => total + cells[index]!.need, 0);
    // Counted from the start of the paper, so rounding in a two-question
    // section is made good in the next one.
    const target = questionsPerLevel(asked, mix);

    for (const index of mine) {
      const cell = cells[index]!;
      for (let question = 0; question < cell.need; question += 1) {
        const open = DIFFICULTIES.filter((level) => free.get(cell.pool)![level] > 0);
        if (open.length === 0) break;
        const level = open.reduce((best, entry) =>
          target[entry] - placed[entry] > target[best] - placed[best] ? entry : best,
        );
        take(index, level, 1);
      }
    }
  }

  // Exchange one question at a time from a level with too many to one with too
  // few — straight across, or through the third level.
  const target = questionsPerLevel(asked, mix);
  const swap = (from: Difficulty, to: Difficulty): number =>
    order.find((index) => plan[index]![from] > 0 && free.get(cells[index]!.pool)![to] > 0) ?? -1;
  const exchange = (index: number, from: Difficulty, to: Difficulty) => {
    take(index, from, -1);
    take(index, to, 1);
  };

  const improve = (): boolean => {
    for (const from of DIFFICULTIES.filter((level) => placed[level] > target[level])) {
      for (const to of DIFFICULTIES.filter((level) => placed[level] < target[level])) {
        const direct = swap(from, to);
        if (direct >= 0) {
          exchange(direct, from, to);
          return true;
        }
        const via = DIFFICULTIES.find((level) => level !== from && level !== to)!;
        const second = swap(via, to);
        const first = swap(from, via);
        if (first >= 0 && second >= 0) {
          exchange(second, via, to);
          exchange(first, from, via);
          return true;
        }
      }
    }
    return false;
  };
  while (improve());

  return plan;
}
