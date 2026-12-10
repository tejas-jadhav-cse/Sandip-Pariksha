import {describe, expect, it} from 'vitest';
import {DEFAULT_SCORING_RULES, type ManualResponse, manualTotal} from '../../lib/engine/score';

/**
 * The half of a paper a person marks (spec §9.2).
 *
 * Both board rules here are about offering more than the student has to do:
 * Q7 shows eight and counts five, Q8 offers two options in each part and
 * counts one. Neither can be decided question by question, which is the whole
 * reason this function exists — and the reason a teacher cannot be asked
 * "does this one count?" while they are marking it.
 */

function answer(
  section: string,
  position: number,
  options: Partial<ManualResponse> = {},
): ManualResponse {
  return {
    questionId: `${section}-${position}`,
    section,
    position,
    attempted: true,
    checked: true,
    marksAwarded: 0,
    ...options,
  };
}

const BEST = {...DEFAULT_SCORING_RULES, q7Counted: 'BEST' as const};

describe('Q7 — eight shown, five counted', () => {
  it('counts every answer when five or fewer were attempted', () => {
    const responses = [1, 2, 3].map((n) => answer('Q7', n, {marksAwarded: 2}));
    const total = manualTotal(responses, 5);

    expect(total.marks).toBe(6);
    expect(total.counted).toHaveLength(3);
    expect(total.notCounted).toEqual([]);
  });

  it('counts the first five attempted and marks the rest not counted', () => {
    const responses = [1, 2, 3, 4, 5, 6].map((n) => answer('Q7', n, {marksAwarded: 2}));
    const total = manualTotal(responses, 5);

    expect(total.marks).toBe(10);
    expect(total.notCounted).toEqual(['Q7-6']);
  });

  it('skips the blanks when it picks the first five', () => {
    const responses = [
      answer('Q7', 1, {attempted: false, marksAwarded: null}),
      answer('Q7', 2, {marksAwarded: 2}),
      answer('Q7', 3, {attempted: false, marksAwarded: null}),
      answer('Q7', 4, {marksAwarded: 1}),
      answer('Q7', 5, {marksAwarded: 2}),
      answer('Q7', 6, {marksAwarded: 2}),
      answer('Q7', 7, {marksAwarded: 0.5}),
      answer('Q7', 8, {marksAwarded: 2}),
    ];
    const total = manualTotal(responses, 5);

    expect(total.counted.sort()).toEqual(['Q7-2', 'Q7-4', 'Q7-5', 'Q7-6', 'Q7-7']);
    expect(total.marks).toBe(7.5);
    expect(total.notCounted).toEqual(['Q7-8']);
  });

  it('can be set to count the best five instead', () => {
    const responses = [
      answer('Q7', 1, {marksAwarded: 0}),
      answer('Q7', 2, {marksAwarded: 2}),
      answer('Q7', 3, {marksAwarded: 2}),
      answer('Q7', 4, {marksAwarded: 2}),
      answer('Q7', 5, {marksAwarded: 1}),
      answer('Q7', 6, {marksAwarded: 2}),
    ];
    expect(manualTotal(responses, 5, BEST).marks).toBe(9);
    // The same answers under the default count ten, not nine — the sixth is
    // dropped by position rather than the first by its mark.
    expect(manualTotal(responses, 5).marks).toBe(7);
  });
});

describe('Q8 — two options, the better one counts', () => {
  it('counts the only option attempted', () => {
    const responses = [
      answer('Q8A', 1, {marksAwarded: 4}),
      answer('Q8A', 2, {attempted: false, marksAwarded: null}),
    ];
    const total = manualTotal(responses, 5);

    expect(total.marks).toBe(4);
    expect(total.notCounted).toEqual([]);
  });

  it('counts the better of two, not the first', () => {
    // A student who tried option 1, got stuck and did option 2 should not be
    // punished for leaving the first on the page (spec §9.2).
    const responses = [answer('Q8A', 1, {marksAwarded: 1}), answer('Q8A', 2, {marksAwarded: 5})];
    const total = manualTotal(responses, 5);

    expect(total.marks).toBe(5);
    expect(total.counted).toEqual(['Q8A-2']);
    expect(total.notCounted).toEqual(['Q8A-1']);
  });

  it('counts each part on its own', () => {
    const responses = [
      answer('Q8A', 1, {marksAwarded: 5}),
      answer('Q8A', 2, {marksAwarded: 2}),
      answer('Q8B', 1, {marksAwarded: 3}),
      answer('Q8B', 2, {marksAwarded: 4}),
    ];
    const total = manualTotal(responses, 5);

    expect(total.marks).toBe(9);
    expect(total.counted.sort()).toEqual(['Q8A-1', 'Q8B-2']);
  });
});

describe('what still holds the paper open', () => {
  it('waits for an unmarked answer that counts', () => {
    const responses = [
      answer('Q7', 1, {checked: false, marksAwarded: null}),
      answer('Q7', 2, {marksAwarded: 2}),
    ];
    expect(manualTotal(responses, 5).pending).toBe(true);
  });

  it('does not wait for a sixth Q7 answer that can never count', () => {
    // Nobody has to read it, so nobody should have to before the student
    // gets their total.
    const responses = [1, 2, 3, 4, 5].map((n) => answer('Q7', n, {marksAwarded: 2}));
    responses.push(answer('Q7', 6, {checked: false, marksAwarded: null}));

    const total = manualTotal(responses, 5);
    expect(total.pending).toBe(false);
    expect(total.marks).toBe(10);
  });

  it('does wait for that sixth answer when the best five count', () => {
    const responses = [1, 2, 3, 4, 5].map((n) => answer('Q7', n, {marksAwarded: 2}));
    responses.push(answer('Q7', 6, {checked: false, marksAwarded: null}));

    expect(manualTotal(responses, 5, BEST).pending).toBe(true);
  });

  it('waits while one of two attempted Q8 options is unmarked', () => {
    // "The higher of the two" is not decided until both have a mark.
    const responses = [
      answer('Q8A', 1, {marksAwarded: 2}),
      answer('Q8A', 2, {checked: false, marksAwarded: null}),
    ];
    expect(manualTotal(responses, 5).pending).toBe(true);
  });

  it('does not wait for an option the student left blank', () => {
    const responses = [
      answer('Q8A', 1, {marksAwarded: 5}),
      answer('Q8A', 2, {attempted: false, checked: false, marksAwarded: null}),
    ];
    expect(manualTotal(responses, 5).pending).toBe(false);
  });

  it('is settled when there is nothing manual at all', () => {
    expect(manualTotal([], 5)).toMatchObject({marks: 0, pending: false, notCounted: []});
  });
});

describe('what a teacher is still asked to read', () => {
  it('asks for the unmarked Q8 option even though it is not currently counted', () => {
    // The trap: "the better of the two" provisionally picks the marked
    // option, so the unmarked one looks like it does not count — and a
    // queue built on `counted` would never show it again.
    const responses = [
      answer('Q8A', 1, {marksAwarded: 1}),
      answer('Q8A', 2, {checked: false, marksAwarded: null}),
    ];
    const total = manualTotal(responses, 5);

    expect(total.counted).toEqual(['Q8A-1']);
    expect(total.needsMark).toEqual(['Q8A-2']);
  });

  it('does not ask for a Q7 answer that cannot count', () => {
    const responses = [1, 2, 3, 4, 5].map((n) => answer('Q7', n, {marksAwarded: 2}));
    responses.push(answer('Q7', 6, {checked: false, marksAwarded: null}));

    expect(manualTotal(responses, 5).needsMark).toEqual([]);
  });

  it('asks for nothing once everything that matters has a mark', () => {
    const responses = [
      answer('Q7', 1, {marksAwarded: 2}),
      answer('Q8A', 1, {marksAwarded: 5}),
      answer('Q8A', 2, {marksAwarded: 1}),
    ];
    const total = manualTotal(responses, 5);

    expect(total.needsMark).toEqual([]);
    expect(total.pending).toBe(false);
    expect(total.marks).toBe(7);
  });
});
