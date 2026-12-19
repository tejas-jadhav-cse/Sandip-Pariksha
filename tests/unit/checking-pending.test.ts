import {describe, expect, it} from 'vitest';
import {DEFAULT_SCORING_RULES} from '../../lib/engine/score';
import {
  type AttemptManualHalf,
  type ManualAnswerRow,
  answerKey,
  pickOrder,
  tallyByPaper,
  tallyByQuestion,
  wantedAnswers,
} from '../../lib/checking/pending';

/**
 * One number for "waiting for a mark" (D-58).
 *
 * The dashboard, the sidebar badge and both checking queues count the same
 * rows through the same `needsMark` set. The by-paper queue used to count
 * every manual answer without a mark — blank ones, a sixth Q7 answer — and so
 * read 137 where the by-question queue read 130.
 */

const PAPER = 'paper-1';

/** A board paper's manual half: Q7.1–Q7.8, Q8A options 1–2, Q8B options 1–2. */
const items = [
  ...Array.from({length: 8}, (_, index) => ({
    questionId: `q7-${index + 1}`,
    section: 'Q7',
    position: index + 1,
  })),
  {questionId: 'q8a-1', section: 'Q8A', position: 1},
  {questionId: 'q8a-2', section: 'Q8A', position: 2},
  {questionId: 'q8b-1', section: 'Q8B', position: 1},
  {questionId: 'q8b-2', section: 'Q8B', position: 2},
];

/**
 * Six Q7 answers written (the first six), two left blank; both Q8A options
 * written; Q8B left blank. Every question was visited, so every one has a row.
 */
function attempt(
  attemptId: string,
  checked: Record<string, number> = {},
): {half: AttemptManualHalf; rows: ManualAnswerRow[]} {
  const written = new Set(['q7-1', 'q7-2', 'q7-3', 'q7-4', 'q7-5', 'q7-6', 'q8a-1', 'q8a-2']);
  const answers = new Map(
    items.map((item) => [
      item.questionId,
      {
        answer: written.has(item.questionId) ? 'something' : '',
        marksAwarded: checked[item.questionId] ?? null,
        checkedAt: item.questionId in checked ? new Date('2026-12-10T10:00:00Z') : null,
      },
    ]),
  );

  return {
    half: {attemptId, shortAttempt: 5, items, answers},
    rows: items.map((item) => ({
      attemptId,
      questionId: item.questionId,
      paperId: PAPER,
      submittedAt: new Date('2026-12-09T10:00:00Z'),
      checkedAt: answers.get(item.questionId)!.checkedAt,
    })),
  };
}

describe('waiting for a mark', () => {
  it('counts five Q7 answers and both Q8A options, not every unmarked row', () => {
    const {half, rows} = attempt('a1');
    const wanted = wantedAnswers([half], DEFAULT_SCORING_RULES);

    // The sixth Q7 answer can never count, blanks need no reading, and the
    // better Q8A option is undecided until both have a mark.
    expect(wanted.has(answerKey('a1', 'q7-6'))).toBe(false);
    expect(wanted.has(answerKey('a1', 'q7-7'))).toBe(false);
    expect(wanted.has(answerKey('a1', 'q8a-2'))).toBe(true);
    expect(wanted.has(answerKey('a1', 'q8b-1'))).toBe(false);

    const [paper] = tallyByPaper(rows, wanted);
    expect(paper!.pending).toBe(7);
    // What the old by-paper count said: twelve rows, none marked.
    expect(rows.filter((row) => !row.checkedAt)).toHaveLength(12);
  });

  it('gives the by-paper and by-question queues the same total', () => {
    const one = attempt('a1');
    const two = attempt('a2', {'q7-1': 2, 'q7-2': 1.5, 'q8a-1': 4});
    const rows = [...one.rows, ...two.rows];
    const wanted = wantedAnswers([one.half, two.half], DEFAULT_SCORING_RULES);

    const byPaper = tallyByPaper(rows, wanted);
    const byQuestion = tallyByQuestion(rows, wanted);

    const paperPending = byPaper.reduce((sum, row) => sum + row.pending, 0);
    const questionPending = byQuestion.reduce((sum, row) => sum + row.pending, 0);

    // 7 on the first paper; 7 − 3 marked on the second.
    expect(paperPending).toBe(11);
    expect(questionPending).toBe(paperPending);
    expect(byPaper[0]!.checked).toBe(3);
    expect(byPaper[0]!.students).toBe(2);
  });

  it('leaves a paper out of the by-paper queue once nothing on it is pending', () => {
    const done = attempt('a1', {
      'q7-1': 2,
      'q7-2': 2,
      'q7-3': 2,
      'q7-4': 2,
      'q7-5': 2,
      'q8a-1': 5,
      'q8a-2': 3,
    });
    const wanted = wantedAnswers([done.half], DEFAULT_SCORING_RULES);
    expect(tallyByPaper(done.rows, wanted)).toEqual([]);
    // The question view still lists it, as checked, so it can be reviewed.
    expect(tallyByQuestion(done.rows, wanted).find((row) => row.questionId === 'q7-1')).toEqual(
      expect.objectContaining({pending: 0, checked: 1}),
    );
  });
});

describe('the order answers are offered in', () => {
  const list = [
    {checked: true, wanted: true}, // 0: marked
    {checked: false, wanted: true}, // 1
    {checked: false, wanted: false}, // 2: a sixth Q7 answer
    {checked: false, wanted: true}, // 3
    {checked: false, wanted: true}, // 4
  ];

  it('opens on the first answer that needs a mark', () => {
    expect(pickOrder(list, {})).toEqual([1, 3, 4]);
  });

  it('moves on after the one just saved or skipped, and a skipped one comes back last', () => {
    // Skipping 3 goes to 4, then wraps to 1, and 3 is offered again at the end.
    expect(pickOrder(list, {after: 3})).toEqual([4, 1, 3]);
  });

  it('goes back through marked answers for Previous, without wrapping', () => {
    expect(pickOrder(list, {before: 3})).toEqual([1, 0]);
    expect(pickOrder(list, {before: 0})).toEqual([]);
  });

  it('offers everything, not-counted answers included, while reviewing', () => {
    expect(pickOrder(list, {reviewing: true})).toEqual([0, 1, 2, 3, 4]);
    expect(pickOrder(list, {before: 3, reviewing: true})).toEqual([2, 1, 0]);
  });
});
