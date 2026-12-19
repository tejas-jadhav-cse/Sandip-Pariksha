/**
 * The faculty paper builder (spec §12.3 `/f/papers`, §8.1 "MODEL / PYQ /
 * SERIES / LIVE — faculty-built"): the arithmetic, with no database.
 *
 * A built paper is the full mock's own shape — the same cells, in the same
 * order, from `fullPaperCells` — except that a teacher places the questions
 * instead of the generator drawing them. Each cell (one chapter × one
 * section) has a row of slots, as many as the blueprint asks for, OR options
 * included: Q7 shows eight for five, Q8A and Q8B offer two each.
 *
 * Three rules carry over from the generator unchanged:
 * - **Never a smaller paper.** An empty slot is a short cell, reported by
 *   chapter and section; a paper with one is a Draft that cannot be
 *   published or used for a live exam.
 * - **No question twice** in one paper.
 * - **Least seen first** when filling: the questions students have met
 *   fewest times are placed first (`leastSeenFirst`).
 *
 * Pure: the screen runs the same functions for its live grid that the
 * server runs before it saves.
 */
import {
  type Blueprint,
  type BlueprintSection,
  type SectionCode,
  sectionMarks,
} from '../engine/blueprint';
import {
  type BankQuestion,
  type Cell,
  type ShortCell,
  fitsSection,
  fullPaperCells,
  leastSeenFirst,
  orGroupFor,
} from '../engine/paper';
import type {Rng} from '../engine/random';
import type {PaperItemRef} from '../engine/view';

/** What the builder makes. A PYQ is transcribed from the board's paper, never built. */
export const BUILDER_KINDS = ['MODEL', 'LIVE'] as const;
export type BuilderKind = (typeof BUILDER_KINDS)[number];

export function isBuilderKind(value: unknown): value is BuilderKind {
  return BUILDER_KINDS.includes(value as BuilderKind);
}

/** One chapter × one section of the blueprint, and how many questions it takes. */
export interface BuilderCell {
  key: string;
  chapterCode: string;
  section: BlueprintSection;
  need: number;
}

/** Cell key → the question in each of its slots; `null` is an empty slot. */
export type SlotIds = Record<string, (string | null)[]>;

export function cellKey(section: SectionCode, chapterCode: string): string {
  return `${section}:${chapterCode}`;
}

/** Every cell a full paper fills, in the generator's order: section by section, chapter by chapter. */
export function builderCells(blueprint: Blueprint): BuilderCell[] {
  return fullPaperCells(blueprint).map((cell: Cell) => ({
    key: cellKey(cell.section.code, cell.chapterCode),
    chapterCode: cell.chapterCode,
    section: cell.section,
    need: cell.need,
  }));
}

export function emptySlots(cells: readonly BuilderCell[]): SlotIds {
  return Object.fromEntries(
    cells.map((cell) => [cell.key, Array<string | null>(cell.need).fill(null)]),
  );
}

/** Every question placed anywhere in the paper. */
export function usedIds(slots: SlotIds): Set<string> {
  const used = new Set<string>();
  for (const row of Object.values(slots)) {
    for (const id of row) if (id) used.add(id);
  }
  return used;
}

/** One slot changed, everything else as it was. `null` empties it. */
export function withSlot(slots: SlotIds, key: string, index: number, id: string | null): SlotIds {
  const row = [...(slots[key] ?? [])];
  row[index] = id;
  return {...slots, [key]: row};
}

/**
 * Who may be placed in a built paper at all.
 *
 * A PUBLISHED bank question, or one already in this paper that its own live
 * reservation is holding back. A question RESERVED by another live paper is
 * that exam's and is never offered (D-62); a draft, one waiting for review or
 * an archived one is not in the bank. `inPractice` does not matter here: a
 * question that came with a model paper may go into another paper.
 *
 * `exposed` is for a live exam paper: questions sitting in a published model
 * paper, PYQ or series paper, which any student can open today. Reserving
 * one would not take it out of that paper, so it is not offered — unless
 * this paper already holds it.
 */
export function inBuilderPool(
  question: {id: string; status: string},
  ownIds: ReadonlySet<string>,
  exposed: ReadonlySet<string> = new Set(),
): boolean {
  if (exposed.has(question.id) && !ownIds.has(question.id)) return false;
  if (question.status === 'PUBLISHED') return true;
  return question.status === 'RESERVED' && ownIds.has(question.id);
}

/** The right chapter, and the right kind of question for the section (and language, for Q8). */
export function fitsCell(
  question: Pick<BankQuestion, 'chapterCode' | 'type' | 'codeLanguage'>,
  cell: BuilderCell,
): boolean {
  return question.chapterCode === cell.chapterCode && fitsSection(question, cell.section);
}

/**
 * The questions that may go into a slot of this cell: they fit it and are
 * not anywhere in the paper yet — including the slot being swapped, whose
 * own question is the one being replaced. Least seen first, then the bank's
 * order, so the list is the same every time it is opened.
 */
export function eligibleFor<Q extends BankQuestion>(
  cell: BuilderCell,
  pool: readonly Q[],
  slots: SlotIds,
): Q[] {
  const used = usedIds(slots);
  return pool
    .filter((question) => !used.has(question.id) && fitsCell(question, cell))
    .map((question, index) => ({question, index}))
    .sort((a, b) => a.question.seenCount - b.question.seenCount || a.index - b.index)
    .map(({question}) => question);
}

/**
 * Fills every empty slot the way a full mock is drawn: cell by cell in the
 * generator's order, least seen first, never a question twice. Slots that
 * already hold a question keep it. Cells the bank cannot fill come back as
 * short cells — `have` is what the cell holds after filling.
 */
export function autoFill(
  cells: readonly BuilderCell[],
  pool: readonly BankQuestion[],
  slots: SlotIds,
  rng: Rng,
): {slots: SlotIds; shortCells: ShortCell[]} {
  const next: SlotIds = {};
  const used = usedIds(slots);
  const shortCells: ShortCell[] = [];

  for (const cell of cells) {
    const row = padded(slots[cell.key], cell.need);
    const empty = row.flatMap((id, index) => (id === null ? [index] : []));

    if (empty.length > 0) {
      const candidates = pool.filter(
        (question) => !used.has(question.id) && fitsCell(question, cell),
      );
      const picked = leastSeenFirst(candidates, empty.length, rng);
      picked.forEach((question, index) => {
        row[empty[index]!] = question.id;
        used.add(question.id);
      });
      if (picked.length < empty.length) {
        shortCells.push({
          chapterCode: cell.chapterCode,
          section: cell.section.code,
          need: cell.need,
          have: cell.need - (empty.length - picked.length),
        });
      }
    }
    next[cell.key] = row;
  }

  return {slots: next, shortCells};
}

function padded(row: readonly (string | null)[] | undefined, need: number): (string | null)[] {
  const out = (row ?? []).slice(0, need);
  while (out.length < need) out.push(null);
  return out;
}

/** Marks one bank question of a section carries: a Q6 pair is worth 1 (D-16). */
function marksPerQuestion(section: BlueprintSection): number {
  return section.code === 'Q6' ? 1 : section.marksEach;
}

export interface Completeness {
  /** Every cell full and the paper adds up to the blueprint's total. */
  complete: boolean;
  shortCells: ShortCell[];
  filled: number;
  needed: number;
  /**
   * Marks the paper counts so far: Q7 counts five answers however many are
   * shown, each Q8 part counts one option.
   */
  marks: number;
  totalMarks: number;
  /** Section code → questions placed and asked for. */
  sections: Partial<Record<SectionCode, {filled: number; needed: number}>>;
}

/** Where the paper stands against its blueprint. */
export function completeness(
  blueprint: Blueprint,
  cells: readonly BuilderCell[],
  slots: SlotIds,
): Completeness {
  const shortCells: ShortCell[] = [];
  const sections: Completeness['sections'] = {};
  let filled = 0;
  let needed = 0;

  for (const cell of cells) {
    const have = padded(slots[cell.key], cell.need).filter((id) => id !== null).length;
    filled += have;
    needed += cell.need;
    const section = sections[cell.section.code] ?? {filled: 0, needed: 0};
    section.filled += have;
    section.needed += cell.need;
    sections[cell.section.code] = section;
    if (have < cell.need) {
      shortCells.push({
        chapterCode: cell.chapterCode,
        section: cell.section.code,
        need: cell.need,
        have,
      });
    }
  }

  const marks = blueprint.sections.reduce((total, section) => {
    const placed = sections[section.code]?.filled ?? 0;
    return total + Math.min(placed * marksPerQuestion(section), sectionMarks(section));
  }, 0);

  return {
    complete: shortCells.length === 0 && marks === blueprint.totalMarks,
    shortCells,
    filled,
    needed,
    marks,
    totalMarks: blueprint.totalMarks,
    sections,
  };
}

/**
 * The paper's items, exactly as an uploaded paper or a full mock stores them:
 * positions counted from 1 in each section, in cell order; Q8A's options in
 * OR group 1 and Q8B's in group 2. Empty slots are left out.
 */
export function slotsToItems(cells: readonly BuilderCell[], slots: SlotIds): PaperItemRef[] {
  const positions = new Map<SectionCode, number>();
  const items: PaperItemRef[] = [];
  for (const cell of cells) {
    for (const id of padded(slots[cell.key], cell.need)) {
      if (!id) continue;
      const code = cell.section.code;
      const position = (positions.get(code) ?? 0) + 1;
      positions.set(code, position);
      items.push({section: code, position, questionId: id, orGroup: orGroupFor(code)});
    }
  }
  return items;
}

/**
 * A saved paper's items back into slots. An item whose chapter or section no
 * longer has a cell with room — the blueprint changed, or the question was
 * moved to another concept — comes back in `stray` and leaves the paper on
 * the next save.
 */
export function itemsToSlots(
  cells: readonly BuilderCell[],
  items: readonly Pick<PaperItemRef, 'section' | 'position' | 'questionId'>[],
  chapterOf: ReadonlyMap<string, string>,
): {slots: SlotIds; stray: string[]} {
  const slots = emptySlots(cells);
  const stray: string[] = [];
  const placed = new Set<string>();
  const ordered = [...items].sort((a, b) =>
    a.section === b.section ? a.position - b.position : a.section.localeCompare(b.section),
  );

  for (const item of ordered) {
    const chapter = chapterOf.get(item.questionId);
    const cell = cells.find(
      (candidate) => candidate.section.code === item.section && candidate.chapterCode === chapter,
    );
    const row = cell ? slots[cell.key]! : null;
    const free = row ? row.indexOf(null) : -1;
    if (!row || free === -1 || placed.has(item.questionId)) {
      stray.push(item.questionId);
      continue;
    }
    row[free] = item.questionId;
    placed.add(item.questionId);
  }

  return {slots, stray};
}

/** Why a set of slots cannot be saved as it is. */
export interface SlotProblem {
  code: 'unknownCell' | 'tooMany' | 'notInBank' | 'wrongCell' | 'duplicate';
  cell: string;
  questionId?: string;
}

/**
 * The server's check before it saves: every slot belongs to a cell, no cell
 * holds more than it asks for, every question is in the builder's pool and
 * fits its cell, and none appears twice.
 */
export function checkSlots(
  cells: readonly BuilderCell[],
  pool: ReadonlyMap<string, Pick<BankQuestion, 'chapterCode' | 'type' | 'codeLanguage'>>,
  slots: SlotIds,
): SlotProblem[] {
  const problems: SlotProblem[] = [];
  const byKey = new Map(cells.map((cell) => [cell.key, cell]));
  const seen = new Set<string>();

  for (const [key, row] of Object.entries(slots)) {
    const cell = byKey.get(key);
    const ids = row.filter((id): id is string => typeof id === 'string' && id !== '');
    if (!cell) {
      if (ids.length > 0) problems.push({code: 'unknownCell', cell: key});
      continue;
    }
    if (row.slice(cell.need).some((id) => typeof id === 'string' && id !== '')) {
      problems.push({code: 'tooMany', cell: key});
    }
    for (const id of ids) {
      if (seen.has(id)) {
        problems.push({code: 'duplicate', cell: key, questionId: id});
        continue;
      }
      seen.add(id);
      const question = pool.get(id);
      if (!question) problems.push({code: 'notInBank', cell: key, questionId: id});
      else if (!fitsCell(question, cell))
        problems.push({code: 'wrongCell', cell: key, questionId: id});
    }
  }

  return problems;
}

/**
 * Slots with every question the pool no longer allows taken out — before an
 * auto-fill, so a question archived since the page was opened becomes an
 * empty slot to fill rather than an error.
 */
export function keepEligible(
  cells: readonly BuilderCell[],
  pool: ReadonlyMap<string, Pick<BankQuestion, 'chapterCode' | 'type' | 'codeLanguage'>>,
  slots: SlotIds,
): SlotIds {
  const seen = new Set<string>();
  return Object.fromEntries(
    cells.map((cell) => [
      cell.key,
      padded(slots[cell.key], cell.need).map((id) => {
        if (!id || seen.has(id)) return null;
        const question = pool.get(id);
        if (!question || !fitsCell(question, cell)) return null;
        seen.add(id);
        return id;
      }),
    ]),
  );
}

/**
 * Why a built paper is shown read-only, or null when it can be edited. Only a
 * Draft nobody has sat can change: a published paper is in front of students
 * (or on offer to a live exam), and a used one holds somebody's result.
 */
export type BuildLock = 'published' | 'used' | null;

export function buildLock(paper: {status: string; attempts: number; liveExams: number}): BuildLock {
  if (paper.attempts > 0 || paper.liveExams > 0) return 'used';
  if (paper.status !== 'DRAFT') return 'published';
  return null;
}

/** The settings a built paper is stored with; `built` is what marks it as the builder's. */
export function builtSettings(kind: BuilderKind): {
  examScreen: true;
  instantFeedback: false;
  integrity: boolean;
  built: true;
} {
  // Anti-cheating is for the hall; a model paper is sat at home (D-112).
  return {examScreen: true, instantFeedback: false, integrity: kind === 'LIVE', built: true};
}

export function isBuiltPaper(settings: unknown): boolean {
  return ((settings ?? {}) as {built?: unknown}).built === true;
}

/**
 * What a save does to the bank (D-62). A live exam paper holds its questions
 * back from Practice and mock tests from the moment it is saved; one taken
 * out of the paper goes back to the bank, unless another live paper holds it
 * too. A model paper reserves nothing.
 */
export function reservationChanges(
  kind: BuilderKind,
  before: readonly string[],
  after: readonly string[],
  heldElsewhere: ReadonlySet<string>,
): {reserve: string[]; release: string[]} {
  if (kind !== 'LIVE') return {reserve: [], release: []};
  const kept = new Set(after);
  return {
    reserve: [...kept],
    release: [...new Set(before)].filter((id) => !kept.has(id) && !heldElsewhere.has(id)),
  };
}
