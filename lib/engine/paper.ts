/**
 * Paper generation (spec §8.1).
 *
 * Pure: it is handed a bank and gives back a list of `PaperItem`s. Reading the
 * bank, writing the paper and creating the attempt belong to the service layer.
 *
 * Two rules run through all of it.
 *
 * **Never a smaller paper.** A board-pattern paper that quietly drops the two
 * Q5 questions nobody wrote is worse than no paper: a student practises on
 * 74 marks, walks into 80, and nobody finds out until February. So a cell that
 * cannot be filled comes back as a short cell with the chapter, the section,
 * what was needed and what there was — the faculty screens turn that into
 * "chapter 3 needs 4 more Q4 questions".
 *
 * **Least seen first.** Within a cell, the questions this student has answered
 * fewest times come first, and ties are broken by the attempt's own seed. A
 * student taking their fourth mock should meet new questions, not the same
 * forty in a new order.
 *
 * A paper may also be asked for with a difficulty mix (D-171). The mix never
 * changes the pattern: it only decides which of a cell's questions are taken.
 * Where the bank is short of a level, the nearest thing to the mix is made,
 * and `difficulty` on the paper says what it came to.
 */
import type {QuestionTypeCode} from '../questions/definition';
import {
  type Blueprint,
  type BlueprintSection,
  type SectionCode,
  questionsForCell,
} from './blueprint';
import {
  DIFFICULTIES,
  type Difficulty,
  type DifficultyCounts,
  type DifficultyMix,
  noQuestions,
  planDifficulty,
} from './difficulty';
import {type Rng, shuffle} from './random';
import type {PaperItemRef} from './view';

/** A candidate question, already filtered to this stream's live, published bank. */
export interface BankQuestion {
  id: string;
  chapterCode: string;
  conceptId: string;
  type: QuestionTypeCode;
  codeLanguage: string | null;
  marks: number;
  difficulty: Difficulty;
  /** How many times this student has answered it before. */
  seenCount: number;
}

export interface ShortCell {
  /** Null when the section draws on every chosen chapter at once. */
  chapterCode: string | null;
  section: SectionCode;
  need: number;
  have: number;
}

export interface GeneratedPaper {
  items: PaperItemRef[];
  totalMarks: number;
  /** Null for the untimed practice kinds (spec §8.1). */
  durationMin: number | null;
  /** How many questions were asked for and how many there were, by kind. */
  requested: number;
  /** Questions printed at each level. */
  difficulty: DifficultyCounts;
}

export type Generation = {ok: true; paper: GeneratedPaper} | {ok: false; shortCells: ShortCell[]};

/** Sections a student practises against without a clock — the objective ones. */
export const OBJECTIVE_SECTIONS: readonly SectionCode[] = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'];

const OBJECTIVE_TYPES: readonly QuestionTypeCode[] = ['FIB', 'TF', 'MCQ1', 'MCQ2', 'MCQ3'];

/**
 * Minutes a part-paper is worth: the board's own duration, in proportion to
 * the marks, rounded up to the next five and never under a quarter of an hour
 * (spec §8.1).
 *
 * The 150 and the 80 come out of the blueprint, not out of this file: a board
 * that moves to a two-hour paper should mean an edit in the blueprint editor
 * (spec §0.3).
 */
export function partPaperDuration(blueprint: Blueprint, marks: number): number {
  if (marks <= 0) return 0;
  const proportional = (blueprint.durationMin * marks) / blueprint.totalMarks;
  return Math.max(15, Math.ceil(proportional / 5) * 5);
}

function sectionOf(blueprint: Blueprint, code: SectionCode): BlueprintSection | undefined {
  return blueprint.sections.find((section) => section.code === code);
}

/** Does this question belong in this section? Q8 also has to be the right language. */
export function fitsSection(
  question: Pick<BankQuestion, 'type' | 'codeLanguage'>,
  section: BlueprintSection,
): boolean {
  if (question.type !== section.type) return false;
  if (section.code === 'Q8A' || section.code === 'Q8B') {
    return (question.codeLanguage ?? '').toUpperCase() === section.language.toUpperCase();
  }
  return true;
}

/**
 * Picks `count` questions, least-seen first.
 *
 * Questions are grouped by how often this student has met them and each group
 * is shuffled on its own, so the order inside a group is still the attempt's
 * own and the groups stay in order. A student who has seen nothing sees a
 * plain shuffle; a student on their fifth mock sees the leftovers first.
 */
export function leastSeenFirst(
  pool: readonly BankQuestion[],
  count: number,
  rng: Rng,
): BankQuestion[] {
  if (count <= 0) return [];

  const byCount = new Map<number, BankQuestion[]>();
  for (const question of pool) {
    const group = byCount.get(question.seenCount) ?? [];
    group.push(question);
    byCount.set(question.seenCount, group);
  }

  return [...byCount.keys()]
    .sort((a, b) => a - b)
    .flatMap((seen) => shuffle(byCount.get(seen)!, rng))
    .slice(0, count);
}

export interface Cell {
  section: BlueprintSection;
  chapterCode: string;
  need: number;
}

/**
 * The cells a paper has to fill.
 *
 * `includeOptional` adds the OR marks — Q7's extra three questions and Q8's
 * second options. A full mock offers them, because the board's paper does; a
 * custom mock built from three chapters does not, which is what the practice
 * screen's own arithmetic shows (design/StudentPractice.dc.html).
 */
function cellsFor(
  blueprint: Blueprint,
  options: {
    chapterCodes?: readonly string[];
    sections?: readonly SectionCode[];
    includeOptional: boolean;
  },
): Cell[] {
  const chapters = options.chapterCodes
    ? Object.keys(blueprint.matrix).filter((code) => options.chapterCodes!.includes(code))
    : Object.keys(blueprint.matrix);

  const wanted = options.sections;
  const cells: Cell[] = [];

  for (const section of blueprint.sections) {
    if (wanted && !wanted.includes(section.code)) continue;

    for (const chapterCode of chapters) {
      const base = blueprint.matrix[chapterCode]?.[section.code] ?? 0;
      const optional = options.includeOptional
        ? (blueprint.optionalMatrix[chapterCode]?.[section.code] ?? 0)
        : 0;
      const need = questionsForCell(section, base + optional);
      if (need > 0) cells.push({section, chapterCode, need});
    }
  }

  return cells;
}

/** Q8A's two alternatives share group 1, Q8B's share group 2 (spec §7). */
export function orGroupFor(code: SectionCode): number | null {
  if (code === 'Q8A') return 1;
  if (code === 'Q8B') return 2;
  return null;
}

/**
 * Fills a list of cells, or reports every one that came up short.
 *
 * It keeps going after the first short cell on purpose: a teacher who is told
 * "chapter 3 needs 4 more Q4" fixes that, regenerates, and is told about
 * chapter 5. One list of everything missing is one trip to the question bank.
 */
function fill(
  cells: readonly Cell[],
  bank: readonly BankQuestion[],
  rng: Rng,
  mix?: DifficultyMix | null,
):
  {items: PaperItemRef[]; marks: number; difficulty: DifficultyCounts} | {shortCells: ShortCell[]} {
  const plan = mix ? planFor(cells, bank, mix, rng) : null;
  const difficulty = noQuestions();
  const used = new Set<string>();
  const shortCells: ShortCell[] = [];
  const items: PaperItemRef[] = [];
  const nextPosition = new Map<SectionCode, number>();
  let marks = 0;

  for (const [index, cell] of cells.entries()) {
    const pool = bank.filter(
      (question) =>
        !used.has(question.id) &&
        question.chapterCode === cell.chapterCode &&
        fitsSection(question, cell.section),
    );

    if (pool.length < cell.need) {
      shortCells.push({
        chapterCode: cell.chapterCode,
        section: cell.section.code,
        need: cell.need,
        have: pool.length,
      });
      continue;
    }

    const picked = plan
      ? shuffle(
          DIFFICULTIES.flatMap((level) =>
            leastSeenFirst(
              pool.filter((question) => question.difficulty === level),
              plan[index]![level],
              rng,
            ),
          ),
          rng,
        )
      : leastSeenFirst(pool, cell.need, rng);

    for (const question of picked) {
      used.add(question.id);
      difficulty[question.difficulty] += 1;
      const position = (nextPosition.get(cell.section.code) ?? 0) + 1;
      nextPosition.set(cell.section.code, position);
      items.push({
        section: cell.section.code,
        position,
        questionId: question.id,
        orGroup: orGroupFor(cell.section.code),
      });
      marks += question.marks;
    }
  }

  if (shortCells.length > 0) return {shortCells};
  return {items, marks, difficulty};
}

/** The questions a cell draws on; cells with the same key share them. */
function poolKey(cell: Cell): string {
  const language =
    cell.section.code === 'Q8A' || cell.section.code === 'Q8B'
      ? cell.section.language.toUpperCase()
      : '';
  return `${cell.chapterCode}|${cell.section.type}|${language}`;
}

/** How many questions of each level every cell takes, given what the bank holds. */
function planFor(
  cells: readonly Cell[],
  bank: readonly BankQuestion[],
  mix: DifficultyMix,
  rng: Rng,
): DifficultyCounts[] {
  const stock = new Map<string, DifficultyCounts>();
  for (const cell of cells) {
    if (stock.has(poolKey(cell))) continue;
    const counts = noQuestions();
    for (const question of bank) {
      if (question.chapterCode === cell.chapterCode && fitsSection(question, cell.section)) {
        counts[question.difficulty] += 1;
      }
    }
    stock.set(poolKey(cell), counts);
  }
  return planDifficulty(
    cells.map((cell) => ({pool: poolKey(cell), section: cell.section.code, need: cell.need})),
    stock,
    mix,
    rng,
  );
}

/**
 * A full board-pattern paper: every blueprint cell filled exactly, Q7 showing
 * eight for five, Q8 offering two alternatives in each part (spec §2.1).
 *
 * `totalMarks` is the board's 80, not the sum of everything printed: the OR
 * questions are offered, not counted.
 */
export function generateFullMock(
  blueprint: Blueprint,
  bank: readonly BankQuestion[],
  rng: Rng,
  mix?: DifficultyMix | null,
): Generation {
  const cells = cellsFor(blueprint, {includeOptional: true});
  const filled = fill(cells, bank, rng, mix);
  if ('shortCells' in filled) return {ok: false, shortCells: filled.shortCells};

  return {
    ok: true,
    paper: {
      items: filled.items,
      totalMarks: blueprint.totalMarks,
      durationMin: blueprint.durationMin,
      requested: filled.items.length,
      difficulty: filled.difficulty,
    },
  };
}

/**
 * The cells a full board paper fills — the same list, in the same order, that
 * `generateFullMock` fills — for the faculty paper builder, which places the
 * questions cell by cell instead of drawing them all at once.
 */
export function fullPaperCells(blueprint: Blueprint): Cell[] {
  return cellsFor(blueprint, {includeOptional: true});
}

/** How many questions of each type a teacher asked for; absent is none. */
export type SectionCounts = Partial<Record<SectionCode, number>>;

/**
 * The most of each type one paper may ask for. A Q8 part is one question with
 * an optional second to choose from, so it stops at two.
 */
export const COUNT_LIMIT: Record<SectionCode, number> = {
  Q1: 50,
  Q2: 50,
  Q3: 50,
  Q4: 50,
  Q5: 50,
  Q6: 10,
  Q7: 20,
  Q8A: 2,
  Q8B: 2,
};

/**
 * What a teacher asked the generator for (D-171, D-172).
 *
 * Without `counts` the paper keeps the board's pattern: every chapter is the
 * full 80-mark paper, OR options and all, and fewer chapters a part paper in
 * proportion, as a custom mock is. With `counts` the pattern is the
 * teacher's: exactly that many questions of each type — four of one, or only
 * Q1 — spread evenly over the chapters chosen.
 */
export interface PaperRecipe {
  chapterCodes: readonly string[];
  mix: DifficultyMix | null;
  counts: SectionCounts | null;
  /** With `counts`: how many of the Q7s printed a student has to answer. */
  shortAttempt: number | null;
}

type RecipeScope = Pick<PaperRecipe, 'chapterCodes' | 'counts' | 'shortAttempt'>;

/** Marks one bank question of a section carries: a Q6 pair is its own (D-16). */
export function marksPerQuestion(section: BlueprintSection): number {
  return section.code === 'Q6' ? section.marksEach / section.pairs : section.marksEach;
}

/**
 * What a section is worth with `printed` questions in it: all of them, except
 * that Q7 counts only the number to answer and a Q8 part counts one.
 */
export function countedMarks(
  section: BlueprintSection,
  printed: number,
  shortAttempt: number,
): number {
  if (printed <= 0) return 0;
  const counted =
    section.code === 'Q7'
      ? Math.min(printed, shortAttempt)
      : section.code === 'Q8A' || section.code === 'Q8B'
        ? 1
        : printed;
  return counted * marksPerQuestion(section);
}

/** Every chapter in the board's own pattern. */
function isFullPaper(blueprint: Blueprint, recipe: RecipeScope): boolean {
  return (
    recipe.counts === null &&
    Object.keys(blueprint.matrix).every((code) => recipe.chapterCodes.includes(code))
  );
}

/**
 * A paper of exactly the questions asked for, section by section.
 *
 * Each section draws on all the chosen chapters together — the board's
 * chapter weights say nothing about a four-question test — taking in turn
 * from the chapter that has given fewest so far, least seen first.
 */
function generateCounted(
  blueprint: Blueprint,
  bank: readonly BankQuestion[],
  recipe: PaperRecipe & {counts: SectionCounts},
  rng: Rng,
): Generation {
  const mine = bank.filter((question) => recipe.chapterCodes.includes(question.chapterCode));
  const asked = blueprint.sections.flatMap((section) => {
    const need = recipe.counts[section.code] ?? 0;
    return need > 0 ? [{section, need}] : [];
  });

  const keyOf = (section: BlueprintSection) =>
    section.type === 'CODE' ? `CODE|${section.language.toUpperCase()}` : section.type;
  const stock = new Map<string, DifficultyCounts>();
  const wanted = new Map<string, number>();
  const shortCells: ShortCell[] = [];
  for (const {section, need} of asked) {
    const key = keyOf(section);
    const pool = mine.filter((question) => fitsSection(question, section));
    if (!stock.has(key)) {
      const counts = noQuestions();
      for (const question of pool) counts[question.difficulty] += 1;
      stock.set(key, counts);
    }
    const before = wanted.get(key) ?? 0;
    wanted.set(key, before + need);
    // Commerce writes both Q8 parts in HTML, so the second has what is left.
    const have = Math.max(0, pool.length - before);
    if (have < need) shortCells.push({chapterCode: null, section: section.code, need, have});
  }
  if (shortCells.length > 0) return {ok: false, shortCells};

  const plan = recipe.mix
    ? planDifficulty(
        asked.map(({section, need}) => ({pool: keyOf(section), section: section.code, need})),
        stock,
        recipe.mix,
        rng,
      )
    : null;

  const used = new Set<string>();
  const items: PaperItemRef[] = [];
  const difficulty = noQuestions();
  const shortAttempt = recipe.shortAttempt ?? recipe.counts.Q7 ?? 0;
  let marks = 0;

  asked.forEach(({section, need}, index) => {
    const given = new Map<string, number>();
    const pool = mine.filter(
      (question) => fitsSection(question, section) && !used.has(question.id),
    );
    const picked = plan
      ? DIFFICULTIES.flatMap((level) =>
          spreadOverChapters(
            pool.filter((question) => question.difficulty === level),
            plan[index]![level],
            given,
            rng,
          ),
        )
      : spreadOverChapters(pool, need, given, rng);

    shuffle(picked, rng).forEach((question, position) => {
      used.add(question.id);
      difficulty[question.difficulty] += 1;
      items.push({
        section: section.code,
        position: position + 1,
        questionId: question.id,
        orGroup: orGroupFor(section.code),
      });
    });
    marks += countedMarks(section, need, shortAttempt);
  });

  return {
    ok: true,
    paper: {
      items,
      totalMarks: marks,
      durationMin: partPaperDuration(blueprint, marks),
      requested: items.length,
      difficulty,
    },
  };
}

/** `count` questions, each from the chapter that has given fewest so far. */
function spreadOverChapters(
  pool: readonly BankQuestion[],
  count: number,
  given: Map<string, number>,
  rng: Rng,
): BankQuestion[] {
  const byChapter = new Map<string, BankQuestion[]>();
  for (const question of leastSeenFirst(pool, pool.length, rng)) {
    byChapter.set(question.chapterCode, [...(byChapter.get(question.chapterCode) ?? []), question]);
  }
  const chapters = shuffle([...byChapter.keys()], rng);
  const picked: BankQuestion[] = [];
  while (picked.length < count) {
    const open = chapters.filter((code) => byChapter.get(code)!.length > 0);
    if (open.length === 0) break;
    const next = open.reduce((best, code) =>
      (given.get(code) ?? 0) < (given.get(best) ?? 0) ? code : best,
    );
    picked.push(byChapter.get(next)!.shift()!);
    given.set(next, (given.get(next) ?? 0) + 1);
  }
  return picked;
}

export function generateFromRecipe(
  blueprint: Blueprint,
  bank: readonly BankQuestion[],
  recipe: PaperRecipe,
  rng: Rng,
): Generation {
  if (recipe.counts) {
    return generateCounted(blueprint, bank, {...recipe, counts: recipe.counts}, rng);
  }
  return isFullPaper(blueprint, recipe)
    ? generateFullMock(blueprint, bank, rng, recipe.mix)
    : generateCustomMock(blueprint, bank, recipe, rng);
}

/** What a recipe comes to, before anything is drawn: same cells, same arithmetic. */
export function summariseRecipe(
  blueprint: Blueprint,
  recipe: RecipeScope,
): {marks: number; questions: number; durationMin: number; isFull: boolean} {
  const {counts} = recipe;
  if (counts) {
    const shortAttempt = recipe.shortAttempt ?? counts.Q7 ?? 0;
    const marks = blueprint.sections.reduce(
      (total, section) => total + countedMarks(section, counts[section.code] ?? 0, shortAttempt),
      0,
    );
    return {
      marks,
      questions: blueprint.sections.reduce(
        (total, section) => total + (counts[section.code] ?? 0),
        0,
      ),
      durationMin: partPaperDuration(blueprint, marks),
      isFull: false,
    };
  }
  if (isFullPaper(blueprint, recipe)) {
    return {
      marks: blueprint.totalMarks,
      questions: fullPaperCells(blueprint).reduce((total, cell) => total + cell.need, 0),
      durationMin: blueprint.durationMin,
      isFull: true,
    };
  }
  const summary = summariseCustomMock(blueprint, recipe.chapterCodes);
  return {
    marks: summary.totalMarks,
    questions: summary.totalQuestions,
    durationMin: summary.durationMin,
    isFull: false,
  };
}

/**
 * A mock over the chapters a student chose, in board proportion.
 *
 * No OR options: a custom mock is a shorter paper, not a shorter board paper,
 * and the summary the student sees before starting is the base matrix of the
 * chapters they ticked.
 */
export function generateCustomMock(
  blueprint: Blueprint,
  bank: readonly BankQuestion[],
  choice: {
    chapterCodes: readonly string[];
    sections?: readonly SectionCode[];
    mix?: DifficultyMix | null;
  },
  rng: Rng,
): Generation {
  const cells = cellsFor(blueprint, {
    chapterCodes: choice.chapterCodes,
    sections: choice.sections,
    includeOptional: false,
  });
  const filled = fill(cells, bank, rng, choice.mix);
  if ('shortCells' in filled) return {ok: false, shortCells: filled.shortCells};

  return {
    ok: true,
    paper: {
      items: filled.items,
      totalMarks: filled.marks,
      durationMin: partPaperDuration(blueprint, filled.marks),
      requested: filled.items.length,
      difficulty: filled.difficulty,
    },
  };
}

/**
 * One chapter's objective questions, in the proportion the board gives that
 * chapter. Untimed, with the answer shown after each one (spec §8.1).
 *
 * Q6 is the exception, and deliberately so (DECISIONS.md D-48). The board's
 * match question takes one pair from each of four chapters, so a chapter's own
 * blueprint cell is one or two pairs — and a two-item match is barely a
 * question. A chapter test therefore builds its own match from up to four of
 * that chapter's pairs, and leaves Q6 out entirely when there are fewer than
 * two. A practice paper does not have to be the board's paper; a full or
 * custom mock still is.
 */
export const CHAPTER_TEST_MATCH = {min: 2, max: 4} as const;

export function generateChapterTest(
  blueprint: Blueprint,
  bank: readonly BankQuestion[],
  chapterCode: string,
  rng: Rng,
  sections: readonly SectionCode[] = OBJECTIVE_SECTIONS,
): Generation {
  const cells = cellsFor(blueprint, {
    chapterCodes: [chapterCode],
    sections: sections.filter((code) => code !== 'Q6'),
    includeOptional: false,
  });
  const filled = fill(cells, bank, rng);
  if ('shortCells' in filled) return {ok: false, shortCells: filled.shortCells};

  const items = [...filled.items];
  let marks = filled.marks;
  const difficulty = {...filled.difficulty};

  if (sections.includes('Q6')) {
    // Nothing above is a MATCH question, so there is nothing to exclude.
    const pool = bank.filter(
      (question) => question.chapterCode === chapterCode && question.type === 'MATCH',
    );
    const pairs = leastSeenFirst(pool, CHAPTER_TEST_MATCH.max, rng);

    if (pairs.length >= CHAPTER_TEST_MATCH.min) {
      pairs.forEach((question, index) => {
        items.push({section: 'Q6', position: index + 1, questionId: question.id, orGroup: null});
        marks += question.marks;
        difficulty[question.difficulty] += 1;
      });
    }
  }

  return {
    ok: true,
    paper: {items, totalMarks: marks, durationMin: null, requested: items.length, difficulty},
  };
}

/**
 * The loose kinds: a quick test on one concept, a test across several, and a
 * second go at what a student got wrong.
 *
 * These do not refuse a thin bank. A blueprint-shaped paper has to be exactly
 * right or it teaches the wrong thing, but a concept with three questions in
 * it is still worth three questions — and a student reading that concept now
 * is better served by them than by "not available yet" (DECISIONS.md D-44).
 * `requested` says what was asked for so the screen can be honest about it.
 */
function looseTest(
  chosen: readonly BankQuestion[],
  requested: number,
  blueprint: Blueprint | null,
): Generation {
  const nextPosition = new Map<SectionCode, number>();
  const items: PaperItemRef[] = [];
  const difficulty = noQuestions();
  let marks = 0;

  for (const question of chosen) {
    difficulty[question.difficulty] += 1;
    const code = sectionCodeOf(question, blueprint);
    const position = (nextPosition.get(code) ?? 0) + 1;
    nextPosition.set(code, position);
    items.push({section: code, position, questionId: question.id, orGroup: orGroupFor(code)});
    marks += question.marks;
  }

  return {
    ok: true,
    paper: {items, totalMarks: marks, durationMin: null, requested, difficulty},
  };
}

/** Which section a loose question belongs to. Q8 is decided by its language. */
function sectionCodeOf(question: BankQuestion, blueprint: Blueprint | null): SectionCode {
  if (question.type !== 'CODE') {
    const map: Record<Exclude<QuestionTypeCode, 'CODE'>, SectionCode> = {
      FIB: 'Q1',
      TF: 'Q2',
      MCQ1: 'Q3',
      MCQ2: 'Q4',
      MCQ3: 'Q5',
      MATCH: 'Q6',
      SHORT: 'Q7',
    };
    return map[question.type];
  }

  const parts: SectionCode[] = ['Q8A', 'Q8B'];
  const match = blueprint
    ? parts.find((code) => {
        const section = sectionOf(blueprint, code);
        return (
          section?.type === 'CODE' &&
          section.language.toUpperCase() === (question.codeLanguage ?? '').toUpperCase()
        );
      })
    : undefined;
  return match ?? 'Q8A';
}

export const QUICK_TEST_QUESTIONS = 5;
export const CONCEPT_TEST_QUESTIONS = 10;

const isObjective = (question: BankQuestion) => OBJECTIVE_TYPES.includes(question.type);

/** Five objective questions from one concept, answered one at a time. */
export function generateQuickTest(
  bank: readonly BankQuestion[],
  conceptId: string,
  rng: Rng,
  count = QUICK_TEST_QUESTIONS,
): Generation {
  const pool = bank.filter((question) => question.conceptId === conceptId && isObjective(question));
  return looseTest(leastSeenFirst(pool, count, rng), count, null);
}

/**
 * Ten objective questions spread across the concepts a student picked.
 *
 * Round-robin rather than a flat shuffle: ten questions drawn at random from
 * four concepts can easily be seven from one of them, and a student who chose
 * four concepts meant to practise four.
 */
export function generateConceptTest(
  bank: readonly BankQuestion[],
  conceptIds: readonly string[],
  rng: Rng,
  count = CONCEPT_TEST_QUESTIONS,
): Generation {
  const queues = conceptIds.map((conceptId) =>
    leastSeenFirst(
      bank.filter((question) => question.conceptId === conceptId && isObjective(question)),
      count,
      rng,
    ),
  );

  const chosen: BankQuestion[] = [];
  for (let round = 0; chosen.length < count; round += 1) {
    const before = chosen.length;
    for (const queue of queues) {
      if (chosen.length >= count) break;
      const question = queue[round];
      if (question) chosen.push(question);
    }
    if (chosen.length === before) break;
  }

  return looseTest(chosen, count, null);
}

/**
 * What a custom mock would come to, before anything is generated.
 *
 * The practice screen recalculates this on every tick of a chapter box, so it
 * has to be cheap and it has to agree with what `generateCustomMock` then
 * builds — same cells, same arithmetic.
 */
export interface MixRow {
  section: SectionCode;
  marks: number;
  questions: number;
}

export interface CustomMockSummary {
  rows: MixRow[];
  totalMarks: number;
  totalQuestions: number;
  durationMin: number;
}

export function summariseCustomMock(
  blueprint: Blueprint,
  chapterCodes: readonly string[],
  sections?: readonly SectionCode[],
): CustomMockSummary {
  const cells = cellsFor(blueprint, {chapterCodes, sections, includeOptional: false});

  const rows = blueprint.sections
    .filter((section) => !sections || sections.includes(section.code))
    .map((section) => {
      const mine = cells.filter((cell) => cell.section.code === section.code);
      const questions = mine.reduce((total, cell) => total + cell.need, 0);
      const marks = mine.reduce(
        (total, cell) => total + (blueprint.matrix[cell.chapterCode]?.[section.code] ?? 0),
        0,
      );
      return {section: section.code, marks, questions};
    });

  const totalMarks = rows.reduce((total, row) => total + row.marks, 0);

  return {
    rows,
    totalMarks,
    totalQuestions: rows.reduce((total, row) => total + row.questions, 0),
    durationMin: partPaperDuration(blueprint, totalMarks),
  };
}

// ---------------------------------------------------------------------------
// Bank coverage (Phase 2 G6, Launch readiness)
// ---------------------------------------------------------------------------

export interface CoverageCell {
  chapterCode: string;
  section: SectionCode;
  /** Questions one full paper takes from this cell, OR options included. */
  perPaper: number;
  /** Questions `papers` distinct full papers take. */
  need: number;
  /** Questions available to this cell once the cells before it took theirs. */
  have: number;
}

/**
 * Could the bank fill `papers` full mocks with no question repeated between
 * them? Cell by cell, the way the generator counts them.
 *
 * Built on the generator's own cells and pool rule (`cellsFor`,
 * `fitsSection`), so "ready" here and "the mock generates" cannot disagree.
 * Two cells that draw on the same pool — Commerce's Q8A and Q8B are both
 * HTML from one chapter — share it. It is handed out a paper at a time
 * across every cell, the way three papers would actually be drawn: one paper
 * for everyone before a second for anyone. So a bank that holds exactly one
 * paper's worth shows every cell able to fill one paper.
 */
export function bankCoverage(
  blueprint: Blueprint,
  bank: readonly BankQuestion[],
  papers = 3,
): CoverageCell[] {
  const cells = cellsFor(blueprint, {includeOptional: true});
  const left = new Map<string, number>();
  for (const cell of cells) {
    if (left.has(poolKey(cell))) continue;
    left.set(
      poolKey(cell),
      bank.filter(
        (question) =>
          question.chapterCode === cell.chapterCode && fitsSection(question, cell.section),
      ).length,
    );
  }

  const have = cells.map(() => 0);
  for (let round = 0; round < papers; round += 1) {
    cells.forEach((cell, index) => {
      const key = poolKey(cell);
      const give = Math.min(cell.need, left.get(key) ?? 0);
      have[index]! += give;
      left.set(key, (left.get(key) ?? 0) - give);
    });
  }

  return cells.map((cell, index) => ({
    chapterCode: cell.chapterCode,
    section: cell.section.code,
    perPaper: cell.need,
    need: cell.need * papers,
    have: have[index]!,
  }));
}
