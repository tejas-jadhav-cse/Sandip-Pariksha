import {describe, expect, it} from 'vitest';
import type {Blueprint} from '../../lib/engine/blueprint';
import {type BankQuestion, generateFullMock} from '../../lib/engine/paper';
import {mulberry32} from '../../lib/engine/random';
import {
  type BuilderCell,
  type SlotIds,
  autoFill,
  buildLock,
  builderCells,
  builtSettings,
  cellKey,
  checkSlots,
  completeness,
  eligibleFor,
  emptySlots,
  inBuilderPool,
  isBuiltPaper,
  itemsToSlots,
  keepEligible,
  reservationChanges,
  slotsToItems,
  usedIds,
  withSlot,
} from '../../lib/papers/builder';
import {COMMERCE_BLUEPRINT, SCIENCE_BLUEPRINT} from '../../prisma/seed/blueprints';

/**
 * The faculty paper builder (spec §12.3, §8.1): a teacher places the questions
 * of a model paper or a live exam paper cell by cell, against the blueprint.
 *
 * What is defended here is what the generator already promises — the board's
 * paper exactly, never a smaller one, never a question twice — now that a
 * person can put a question in any slot.
 */

const BLUEPRINTS: [string, Blueprint][] = [
  ['XII Science', SCIENCE_BLUEPRINT],
  ['XII Commerce', COMMERCE_BLUEPRINT],
];

/** `copies` × what every cell asks for, each id naming its cell. */
function bankFor(
  blueprint: Blueprint,
  copies: number,
  seen: (id: string) => number = () => 0,
): BankQuestion[] {
  return builderCells(blueprint).flatMap((cell) =>
    Array.from({length: cell.need * copies}, (_, index) => {
      const id = `${cell.key}|${index}`;
      return {
        id,
        chapterCode: cell.chapterCode,
        conceptId: `${cell.chapterCode}.1`,
        type: cell.section.type,
        codeLanguage: cell.section.type === 'CODE' ? cell.section.language : null,
        marks: cell.section.code === 'Q6' ? 1 : cell.section.marksEach,
        seenCount: seen(id),
      };
    }),
  );
}

const byId = (bank: readonly BankQuestion[]) =>
  new Map(bank.map((question) => [question.id, question]));
const allIds = (slots: SlotIds) => Object.values(slots).flat().filter(Boolean) as string[];

describe.each(BLUEPRINTS)('the paper builder · %s', (_name, blueprint) => {
  const cells = builderCells(blueprint);

  it('has the full mock’s cells: 8 Q7 questions shown, two options in each Q8 part', () => {
    const per = (code: string) =>
      cells.filter((cell) => cell.section.code === code).reduce((sum, cell) => sum + cell.need, 0);
    expect(per('Q1')).toBe(10);
    expect(per('Q4')).toBe(10);
    expect(per('Q5')).toBe(2);
    expect(per('Q6')).toBe(4);
    expect(per('Q7')).toBe(8);
    expect(per('Q8A')).toBe(2);
    expect(per('Q8B')).toBe(2);

    // The generator draws exactly as many questions as the builder has slots.
    const mock = generateFullMock(blueprint, bankFor(blueprint, 2), mulberry32(1));
    expect(mock.ok).toBe(true);
    if (mock.ok) expect(mock.paper.items.length).toBe(cells.reduce((sum, c) => sum + c.need, 0));
  });

  it('auto-fills every cell exactly, with no question twice', () => {
    const bank = bankFor(blueprint, 3);
    const {slots, shortCells} = autoFill(cells, bank, emptySlots(cells), mulberry32(7));

    expect(shortCells).toEqual([]);
    for (const cell of cells) {
      const row = slots[cell.key]!;
      expect(row).toHaveLength(cell.need);
      for (const id of row) {
        expect(id).not.toBeNull();
        const question = byId(bank).get(id!)!;
        expect(question.chapterCode).toBe(cell.chapterCode);
        expect(question.type).toBe(cell.section.type);
      }
    }
    const ids = allIds(slots);
    expect(new Set(ids).size).toBe(ids.length);

    const state = completeness(blueprint, cells, slots);
    expect(state.complete).toBe(true);
    expect(state.marks).toBe(blueprint.totalMarks);
    expect(state.filled).toBe(state.needed);
    expect(checkSlots(cells, byId(bank), slots)).toEqual([]);
  });

  it('stores items the way an uploaded paper does: positions per section, Q8 OR groups', () => {
    const bank = bankFor(blueprint, 2);
    const {slots} = autoFill(cells, bank, emptySlots(cells), mulberry32(3));
    const items = slotsToItems(cells, slots);

    for (const code of ['Q1', 'Q4', 'Q7', 'Q8A', 'Q8B'] as const) {
      const positions = items.filter((item) => item.section === code).map((item) => item.position);
      expect(positions).toEqual(positions.map((_, index) => index + 1));
    }
    expect(items.filter((item) => item.section === 'Q8A').every((item) => item.orGroup === 1)).toBe(
      true,
    );
    expect(items.filter((item) => item.section === 'Q8B').every((item) => item.orGroup === 2)).toBe(
      true,
    );
    expect(
      items.filter((item) => !item.section.startsWith('Q8')).every((i) => i.orGroup === null),
    ).toBe(true);
  });

  it('reads saved items back into the same slots', () => {
    const bank = bankFor(blueprint, 2);
    const {slots} = autoFill(cells, bank, emptySlots(cells), mulberry32(11));
    const chapterOf = new Map(bank.map((question) => [question.id, question.chapterCode]));
    const back = itemsToSlots(cells, slotsToItems(cells, slots), chapterOf);
    expect(back.stray).toEqual([]);
    expect(back.slots).toEqual(slots);
  });
});

describe('auto-fill', () => {
  const cells = builderCells(SCIENCE_BLUEPRINT);

  it('reports a cell the bank cannot fill instead of making a smaller paper', () => {
    const q5 = cellKey('Q5', 'SCI-1');
    const bank = bankFor(SCIENCE_BLUEPRINT, 1).filter((question) => !question.id.startsWith(q5));
    const {slots, shortCells} = autoFill(cells, bank, emptySlots(cells), mulberry32(1));

    expect(shortCells).toEqual([{chapterCode: 'SCI-1', section: 'Q5', need: 1, have: 0}]);
    expect(slots[q5]).toEqual([null]);

    const state = completeness(SCIENCE_BLUEPRINT, cells, slots);
    expect(state.complete).toBe(false);
    expect(state.shortCells).toEqual([{chapterCode: 'SCI-1', section: 'Q5', need: 1, have: 0}]);
    expect(state.marks).toBe(SCIENCE_BLUEPRINT.totalMarks - 3);
  });

  it('keeps the questions a teacher placed and fills only the empty slots', () => {
    const bank = bankFor(SCIENCE_BLUEPRINT, 3);
    const q1 = cellKey('Q1', 'SCI-1');
    const placed = withSlot(emptySlots(cells), q1, 1, `${q1}|5`);
    const {slots} = autoFill(cells, bank, placed, mulberry32(5));

    expect(slots[q1]![1]).toBe(`${q1}|5`);
    expect(slots[q1]![0]).not.toBe(`${q1}|5`);
    expect(slots[q1]![0]).not.toBeNull();
  });

  it('places the questions students have seen least first', () => {
    // Every cell has three copies; the first copy's questions have been seen.
    const bank = bankFor(SCIENCE_BLUEPRINT, 2, (id) =>
      Number(id.split('|')[1]) % 2 === 0 ? 5 : 0,
    );
    const {slots} = autoFill(cells, bank, emptySlots(cells), mulberry32(9));
    const seen = new Map(bank.map((question) => [question.id, question.seenCount]));
    expect(allIds(slots).every((id) => seen.get(id) === 0)).toBe(true);
  });
});

describe('choosing a question for a slot', () => {
  const cells = builderCells(SCIENCE_BLUEPRINT);
  const bank = bankFor(SCIENCE_BLUEPRINT, 3, (id) => Number(id.split('|')[1]) % 3);
  const q4: BuilderCell = cells.find((cell) => cell.key === cellKey('Q4', 'SCI-3'))!;

  it('offers only questions of the cell’s chapter and type that are not in the paper', () => {
    const {slots} = autoFill(cells, bank, emptySlots(cells), mulberry32(2));
    const offered = eligibleFor(q4, bank, slots);
    const used = usedIds(slots);

    expect(offered.length).toBe(q4.need * 3 - q4.need);
    for (const question of offered) {
      expect(used.has(question.id)).toBe(false);
      expect(question.chapterCode).toBe('SCI-3');
      expect(question.type).toBe('MCQ2');
    }
    // Least seen first.
    const counts = offered.map((question) => question.seenCount);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
  });

  it('keeps the cell valid whichever offered question is swapped in', () => {
    const {slots} = autoFill(cells, bank, emptySlots(cells), mulberry32(4));
    for (const question of eligibleFor(q4, bank, slots)) {
      const swapped = withSlot(slots, q4.key, 0, question.id);
      expect(checkSlots(cells, byId(bank), swapped)).toEqual([]);
      expect(completeness(SCIENCE_BLUEPRINT, cells, swapped).complete).toBe(true);
    }
  });

  it('never offers a JavaScript program for Science’s HTML part', () => {
    const q8a = cells.find((cell) => cell.section.code === 'Q8A')!;
    const js: BankQuestion = {
      id: 'js-in-chapter-1',
      chapterCode: q8a.chapterCode,
      conceptId: 'x',
      type: 'CODE',
      codeLanguage: 'JS',
      marks: 5,
      seenCount: 0,
    };
    expect(eligibleFor(q8a, [js], emptySlots(cells))).toEqual([]);
  });

  it('lets an empty slot be filled and a filled one emptied', () => {
    const empty = emptySlots(cells);
    const id = `${q4.key}|0`;
    const filled = withSlot(empty, q4.key, 1, id);
    expect(filled[q4.key]![1]).toBe(id);
    expect(empty[q4.key]![1]).toBeNull();
    expect(withSlot(filled, q4.key, 1, null)[q4.key]![1]).toBeNull();
  });
});

describe('the server’s check before a save', () => {
  const cells = builderCells(SCIENCE_BLUEPRINT);
  const bank = bankFor(SCIENCE_BLUEPRINT, 2);
  const pool = byId(bank);
  const q1 = cellKey('Q1', 'SCI-1');
  const q2 = cellKey('Q2', 'SCI-1');

  it('refuses a question twice', () => {
    const slots = withSlot(withSlot(emptySlots(cells), q1, 0, `${q1}|0`), q1, 1, `${q1}|0`);
    expect(checkSlots(cells, pool, slots)).toEqual([
      {code: 'duplicate', cell: q1, questionId: `${q1}|0`},
    ]);
  });

  it('refuses a question in the wrong cell, or one no longer in the pool', () => {
    const slots = withSlot(withSlot(emptySlots(cells), q2, 0, `${q1}|0`), q1, 0, 'archived');
    expect(checkSlots(cells, pool, slots)).toEqual(
      expect.arrayContaining([
        {code: 'wrongCell', cell: q2, questionId: `${q1}|0`},
        {code: 'notInBank', cell: q1, questionId: 'archived'},
      ]),
    );
  });

  it('refuses more questions than a cell asks for, and a cell the blueprint does not have', () => {
    const slots: SlotIds = {
      ...emptySlots(cells),
      [q1]: [`${q1}|0`, `${q1}|1`, `${q1}|2`],
      'Q3:SCI-9': ['x'],
    };
    const codes = checkSlots(cells, pool, slots).map((problem) => problem.code);
    expect(codes).toContain('tooMany');
    expect(codes).toContain('unknownCell');
  });

  it('turns questions that left the pool into empty slots before an auto-fill', () => {
    const slots = withSlot(withSlot(emptySlots(cells), q1, 0, 'archived'), q1, 1, `${q1}|1`);
    expect(keepEligible(cells, pool, slots)[q1]).toEqual([null, `${q1}|1`]);
  });

  it('sends a saved question with nowhere to go back as stray', () => {
    const chapterOf = new Map([
      ['a', 'SCI-1'],
      ['b', 'SCI-1'],
      ['c', 'SCI-1'],
      ['gone', 'SCI-9'],
    ]);
    const {slots, stray} = itemsToSlots(
      cells,
      [
        {section: 'Q1', position: 1, questionId: 'a'},
        {section: 'Q1', position: 2, questionId: 'b'},
        {section: 'Q1', position: 3, questionId: 'c'},
        {section: 'Q1', position: 4, questionId: 'gone'},
      ],
      chapterOf,
    );
    expect(slots[q1]).toEqual(['a', 'b']);
    expect(stray).toEqual(['c', 'gone']);
  });
});

describe('what counts toward the marks', () => {
  const cells = builderCells(SCIENCE_BLUEPRINT);
  const bank = bankFor(SCIENCE_BLUEPRINT, 1);
  const full = autoFill(cells, bank, emptySlots(cells), mulberry32(1)).slots;

  it('counts five Q7 answers however many are shown, but needs all eight shown', () => {
    const q7 = cells.filter((cell) => cell.section.code === 'Q7');
    let slots = full;
    // Empty three of the eight Q7 slots.
    let emptied = 0;
    for (const cell of q7) {
      for (let index = 0; index < cell.need && emptied < 3; index += 1) {
        slots = withSlot(slots, cell.key, index, null);
        emptied += 1;
      }
    }
    const state = completeness(SCIENCE_BLUEPRINT, cells, slots);
    expect(state.marks).toBe(80);
    expect(state.complete).toBe(false);
    expect(state.sections.Q7).toEqual({filled: 5, needed: 8});
  });

  it('counts one option per Q8 part, but needs both offered', () => {
    const q8a = cells.find((cell) => cell.section.code === 'Q8A')!;
    const state = completeness(SCIENCE_BLUEPRINT, cells, withSlot(full, q8a.key, 1, null));
    expect(state.marks).toBe(80);
    expect(state.complete).toBe(false);
    expect(state.shortCells).toEqual([
      {chapterCode: q8a.chapterCode, section: 'Q8A', need: 2, have: 1},
    ]);
  });

  it('counts nothing for an empty paper', () => {
    const state = completeness(SCIENCE_BLUEPRINT, cells, emptySlots(cells));
    expect(state.marks).toBe(0);
    expect(state.filled).toBe(0);
    expect(state.shortCells).toHaveLength(cells.length);
  });
});

describe('Commerce’s two HTML parts draw on one pool', () => {
  it('never puts the same program in Q8A and Q8B', () => {
    const cells = builderCells(COMMERCE_BLUEPRINT);
    // Exactly four HTML programs for chapter 1: two per part.
    const bank = bankFor(COMMERCE_BLUEPRINT, 1);
    const {slots, shortCells} = autoFill(cells, bank, emptySlots(cells), mulberry32(8));
    expect(shortCells).toEqual([]);
    const q8 = [...slots[cellKey('Q8A', 'COM-1')]!, ...slots[cellKey('Q8B', 'COM-1')]!];
    expect(new Set(q8).size).toBe(4);
  });
});

describe('the pool a built paper draws from (D-62)', () => {
  const own = new Set(['mine']);

  it('takes the published bank', () => {
    expect(inBuilderPool({id: 'q', status: 'PUBLISHED'}, own)).toBe(true);
  });

  it('keeps what this paper itself holds back, but not what another live paper does', () => {
    expect(inBuilderPool({id: 'mine', status: 'RESERVED'}, own)).toBe(true);
    expect(inBuilderPool({id: 'theirs', status: 'RESERVED'}, own)).toBe(false);
  });

  it('never takes a draft, one waiting for review, or an archived question', () => {
    for (const status of ['DRAFT', 'IN_REVIEW', 'ARCHIVED']) {
      expect(inBuilderPool({id: 'q', status}, own)).toBe(false);
      expect(inBuilderPool({id: 'mine', status}, own)).toBe(false);
    }
  });

  it('keeps a live paper off questions students can already open in a published paper', () => {
    const exposed = new Set(['open', 'mine']);
    expect(inBuilderPool({id: 'open', status: 'PUBLISHED'}, own, exposed)).toBe(false);
    expect(inBuilderPool({id: 'mine', status: 'PUBLISHED'}, own, exposed)).toBe(true);
  });
});

describe('what a save reserves and releases', () => {
  it('reserves nothing for a model paper', () => {
    expect(reservationChanges('MODEL', ['a'], ['b'], new Set())).toEqual({
      reserve: [],
      release: [],
    });
  });

  it('holds back every question of a live paper and returns the ones taken out', () => {
    expect(reservationChanges('LIVE', ['a', 'b', 'c'], ['b', 'd'], new Set())).toEqual({
      reserve: ['b', 'd'],
      release: ['a', 'c'],
    });
  });

  it('leaves a question another live paper holds reserved', () => {
    expect(reservationChanges('LIVE', ['a', 'b'], [], new Set(['b']))).toEqual({
      reserve: [],
      release: ['a'],
    });
  });
});

describe('when a built paper can change', () => {
  it('is editable only as a draft nobody has sat', () => {
    expect(buildLock({status: 'DRAFT', attempts: 0, liveExams: 0})).toBeNull();
    expect(buildLock({status: 'PUBLISHED', attempts: 0, liveExams: 0})).toBe('published');
    expect(buildLock({status: 'DRAFT', attempts: 2, liveExams: 0})).toBe('used');
    expect(buildLock({status: 'PUBLISHED', attempts: 0, liveExams: 1})).toBe('used');
  });

  it('is marked as built, with anti-cheating on only for a live paper', () => {
    expect(isBuiltPaper(builtSettings('MODEL'))).toBe(true);
    expect(builtSettings('MODEL').integrity).toBe(false);
    expect(builtSettings('LIVE').integrity).toBe(true);
    expect(isBuiltPaper({examScreen: true})).toBe(false);
    expect(isBuiltPaper(null)).toBe(false);
  });
});
