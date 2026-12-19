import {describe, expect, it} from 'vitest';
import {DEFAULT_SCORING_RULES} from '../../lib/engine/score';
import {correctTone, sortQuestionRows} from '../../lib/live/control-room';
import {
  type AnalysisAnswer,
  type AnalysisAttempt,
  type AnalysisItem,
  type AnalysisQuestion,
  analyseLiveExam,
  analysisExportRows,
  distribution,
} from '../../lib/live/question-analysis';
import type {LiveReport} from '../../lib/live/report';
import {buildLiveReportPdf} from '../../lib/pdf/live-report';

/**
 * The live exam's question analysis (spec §14.3): % correct per question,
 * the most-chosen wrong option, and the spread of marks — computed from
 * canonical answers, whichever form they are stored in.
 */

function question(
  id: string,
  type: AnalysisQuestion['type'],
  extra: Partial<AnalysisQuestion> = {},
): AnalysisQuestion {
  return {
    id,
    type,
    body: `Body of ${id}`,
    marks: 1,
    options: null,
    answerKey: null,
    acceptedAnswers: [],
    ...extra,
  };
}

function item(
  questionId: string,
  section: string,
  position: number,
  orGroup: number | null = null,
) {
  return {questionId, section, position, orGroup} satisfies AnalysisItem;
}

let attemptCounter = 0;
function attempt(
  answers: Record<string, Partial<AnalysisAnswer> & {answer: unknown}>,
  scores: Partial<AnalysisAttempt> = {},
): AnalysisAttempt {
  attemptCounter += 1;
  return {
    attemptId: `attempt-${attemptCounter}`,
    scoreAuto: 0,
    scoreTotal: null,
    manualPending: false,
    ...scores,
    answers: Object.entries(answers).map(([questionId, entry]) => ({
      questionId,
      isCorrect: null,
      marksAwarded: null,
      checkedAt: null,
      ...entry,
    })),
  };
}

function analyse(
  items: AnalysisItem[],
  questions: AnalysisQuestion[],
  attempts: AnalysisAttempt[],
  totalMarks = 80,
) {
  return analyseLiveExam({
    items,
    questions,
    attempts,
    totalMarks,
    rules: DEFAULT_SCORING_RULES,
    shortAttempt: 5,
  });
}

function stat(result: ReturnType<typeof analyse>, questionId: string) {
  const found = result.questions.find((row) => row.questionId === questionId);
  if (!found) throw new Error(`no row for ${questionId}`);
  return found;
}

describe('analyseLiveExam — the rows', () => {
  it('lists questions in paper order with section labels, whatever order the items came in', () => {
    const questions = [
      question('a', 'FIB'),
      question('b', 'FIB'),
      question('c', 'MCQ1', {options: ['x', 'y'], answerKey: 0}),
      question('d', 'CODE', {marks: 5}),
      question('e', 'CODE', {marks: 5}),
    ];
    const items = [
      item('e', 'Q8A', 2, 2),
      item('c', 'Q3', 1),
      item('b', 'Q1', 2),
      item('d', 'Q8A', 1, 1),
      item('a', 'Q1', 1),
    ];
    const result = analyse(items, questions, []);

    expect(result.questions.map((row) => [row.label, row.questionId, row.order])).toEqual([
      ['Q1.1', 'a', 0],
      ['Q1.2', 'b', 1],
      ['Q3.1', 'c', 2],
      ['Q8A.1', 'd', 3],
      ['Q8A.2', 'e', 4],
    ]);
    expect(stat(result, 'e').orGroup).toBe(2);
  });

  it('leaves out an item whose question is no longer in the bank', () => {
    const result = analyse([item('gone', 'Q1', 1), item('a', 'Q1', 2)], [question('a', 'FIB')], []);
    expect(result.questions.map((row) => row.label)).toEqual(['Q1.1']);
  });

  it('has no percentages when nobody handed in a paper', () => {
    const result = analyse([item('a', 'Q1', 1)], [question('a', 'FIB', {answerKey: 'x'})], []);
    expect(stat(result, 'a')).toMatchObject({
      sat: 0,
      attempted: 0,
      correct: 0,
      percentCorrect: null,
      averageMarks: null,
    });
  });
});

describe('analyseLiveExam — objective questions', () => {
  it('counts % correct out of everybody who sat, blanks and unvisited questions included', () => {
    const q = question('q', 'MCQ1', {options: ['red', 'green', 'blue'], answerKey: 2});
    const result = analyse(
      [item('q', 'Q3', 1)],
      [q],
      [
        attempt({q: {answer: 2, isCorrect: true, marksAwarded: 1}}),
        attempt({q: {answer: 0, isCorrect: false, marksAwarded: 0}}),
        attempt({q: {answer: null, isCorrect: false, marksAwarded: 0}}),
        // Never opened: no answer at all.
        attempt({}),
      ],
    );
    expect(stat(result, 'q')).toMatchObject({
      sat: 4,
      attempted: 2,
      correct: 1,
      percentCorrect: 25,
      averageMarks: 0.25,
      correctAnswers: [{kind: 'text', text: 'blue'}],
      wrongAnswers: [{answer: {kind: 'text', text: 'red'}, count: 1}],
    });
  });

  it('names the most-chosen wrong option by its canonical index, so shuffling cannot split it', () => {
    // Each student saw these options in a different order; what is stored is
    // the bank's index, so all three "green" answers are the same answer.
    const q = question('q', 'MCQ1', {options: ['red', 'green', 'blue', 'grey'], answerKey: 0});
    const result = analyse(
      [item('q', 'Q3', 1)],
      [q],
      [
        attempt({q: {answer: 1, isCorrect: false, marksAwarded: 0}}),
        attempt({q: {answer: 3, isCorrect: false, marksAwarded: 0}}),
        attempt({q: {answer: 1, isCorrect: false, marksAwarded: 0}}),
        attempt({q: {answer: 1, isCorrect: false, marksAwarded: 0}}),
        attempt({q: {answer: 0, isCorrect: true, marksAwarded: 1}}),
      ],
    );
    expect(stat(result, 'q').wrongAnswers).toEqual([
      {answer: {kind: 'text', text: 'green'}, count: 3},
      {answer: {kind: 'text', text: 'grey'}, count: 1},
    ]);
  });

  it('counts every wrong option ticked in Q4, and full marks only as correct', () => {
    const q = question('q', 'MCQ2', {
      marks: 2,
      options: ['A0', 'A1', 'A2', 'A3', 'A4'],
      answerKey: [0, 1],
    });
    const result = analyse(
      [item('q', 'Q4', 1)],
      [q],
      [
        attempt({q: {answer: [0, 1], isCorrect: true, marksAwarded: 2}}),
        // One right, one wrong: zero under the default rule.
        attempt({q: {answer: [0, 3], isCorrect: false, marksAwarded: 0}}),
        attempt({q: {answer: [1, 3], isCorrect: false, marksAwarded: 0}}),
        // One right only: a partial mark, not "correct".
        attempt({q: {answer: [1], isCorrect: false, marksAwarded: 1}}),
        attempt({q: {answer: [4], isCorrect: false, marksAwarded: 0}}),
      ],
    );
    expect(stat(result, 'q')).toMatchObject({
      correct: 1,
      percentCorrect: 20,
      averageMarks: 0.6,
      correctAnswers: [
        {kind: 'text', text: 'A0'},
        {kind: 'text', text: 'A1'},
      ],
      wrongAnswers: [
        {answer: {kind: 'text', text: 'A3'}, count: 2},
        {answer: {kind: 'text', text: 'A4'}, count: 1},
      ],
    });
  });

  it('groups wrong FIB answers the way the marking compares them, and keeps the top three', () => {
    const q = question('q', 'FIB', {answerKey: '<form>'});
    const answers = [
      '< FORM >',
      'form',
      'Form.',
      ' form ',
      '<table>',
      '<table >',
      'frm',
      'xyz',
      '',
    ];
    const result = analyse(
      [item('q', 'Q1', 1)],
      [q],
      answers.map((answer, index) =>
        attempt({q: {answer, isCorrect: index === 0, marksAwarded: index === 0 ? 1 : 0}}),
      ),
    );
    expect(stat(result, 'q')).toMatchObject({
      sat: 9,
      attempted: 8,
      correct: 1,
      correctAnswers: [{kind: 'text', text: '<form>'}],
      wrongAnswers: [
        {answer: {kind: 'text', text: 'form'}, count: 3},
        {answer: {kind: 'text', text: '<table>'}, count: 2},
        {answer: {kind: 'text', text: 'frm'}, count: 1},
      ],
    });
  });

  it('scores an answer left without a mark by the same rule, rather than calling it wrong', () => {
    const q = question('q', 'FIB', {answerKey: 'Hyper Text Markup Language'});
    const result = analyse(
      [item('q', 'Q1', 1)],
      [q],
      [attempt({q: {answer: 'hyper text  markup language'}}), attempt({q: {answer: 'HTML'}})],
    );
    expect(stat(result, 'q')).toMatchObject({
      correct: 1,
      percentCorrect: 50,
      wrongAnswers: [{answer: {kind: 'text', text: 'html'}, count: 1}],
    });
  });

  it('reports the wrong True/False choice as a value for the screen to translate', () => {
    const q = question('q', 'TF', {answerKey: true});
    const result = analyse(
      [item('q', 'Q2', 1)],
      [q],
      [
        attempt({q: {answer: false, isCorrect: false, marksAwarded: 0}}),
        attempt({q: {answer: false, isCorrect: false, marksAwarded: 0}}),
        attempt({q: {answer: true, isCorrect: true, marksAwarded: 1}}),
        attempt({q: {answer: null, isCorrect: false, marksAwarded: 0}}),
      ],
    );
    expect(stat(result, 'q')).toMatchObject({
      attempted: 3,
      correct: 1,
      correctAnswers: [{kind: 'bool', value: true}],
      wrongAnswers: [{answer: {kind: 'bool', value: false}, count: 2}],
    });
  });

  it('gives each Q6 pair its own row, with the right-column item most often chosen wrongly', () => {
    const pair1 = question('p1', 'MATCH', {body: 'onclick', answerKey: 'a click'});
    const pair2 = question('p2', 'MATCH', {body: 'onload', answerKey: 'page loads'});
    const result = analyse(
      [item('p1', 'Q6', 1), item('p2', 'Q6', 2)],
      [pair1, pair2],
      [
        attempt({
          p1: {answer: 'a click', isCorrect: true, marksAwarded: 1},
          p2: {answer: 'a click', isCorrect: false, marksAwarded: 0},
        }),
        attempt({
          p1: {answer: 'page loads', isCorrect: false, marksAwarded: 0},
          p2: {answer: 'page loads', isCorrect: true, marksAwarded: 1},
        }),
        attempt({
          p1: {answer: 'a click', isCorrect: true, marksAwarded: 1},
          p2: {answer: 'a click', isCorrect: false, marksAwarded: 0},
        }),
      ],
    );
    expect(stat(result, 'p1')).toMatchObject({
      label: 'Q6.1',
      body: 'onclick',
      percentCorrect: (2 / 3) * 100,
      correctAnswers: [{kind: 'text', text: 'a click'}],
      wrongAnswers: [{answer: {kind: 'text', text: 'page loads'}, count: 1}],
    });
    expect(stat(result, 'p2')).toMatchObject({
      label: 'Q6.2',
      correct: 1,
      wrongAnswers: [{answer: {kind: 'text', text: 'a click'}, count: 2}],
    });
  });
});

describe('analyseLiveExam — Q7 and Q8', () => {
  const short = Array.from({length: 6}, (_, index) =>
    question(`s${index + 1}`, 'SHORT', {marks: 2}),
  );
  const code = [question('c1', 'CODE', {marks: 5}), question('c2', 'CODE', {marks: 5})];
  const items = [
    ...short.map((q, index) => item(q.id, 'Q7', index + 1)),
    item('c1', 'Q8A', 1, 1),
    item('c2', 'Q8A', 2, 2),
  ];
  const at = new Date('2026-12-18T10:00:00Z');

  it('averages over the answers a teacher has marked, and counts only answers that need a mark', () => {
    // Six Q7 answers: under "the first five count", the sixth never needs a mark.
    const overAttempted = attempt(
      Object.fromEntries(
        short.map((q, index) => [
          q.id,
          index < 5
            ? {answer: `answer ${index}`, marksAwarded: 2, checkedAt: at}
            : {answer: 'a sixth answer'},
        ]),
      ),
    );
    // One Q7 answer, not marked yet.
    const waiting = attempt({s1: {answer: 'waiting'}, s2: {answer: '   '}}, {manualPending: true});

    const result = analyse(items, [...short, ...code], [overAttempted, waiting]);

    expect(stat(result, 's1')).toMatchObject({
      attempted: 2,
      correct: null,
      percentCorrect: null,
      checked: 1,
      toCheck: 2,
      averageMarks: 2,
      correctAnswers: [],
      wrongAnswers: [],
    });
    // A blank is not attempted and not waited for.
    expect(stat(result, 's2')).toMatchObject({attempted: 1, checked: 1, toCheck: 1});
    expect(stat(result, 's6')).toMatchObject({
      attempted: 1,
      checked: 0,
      toCheck: 0,
      averageMarks: null,
    });
  });

  it('waits for both Q8 options when a student wrote both and only one has a mark', () => {
    const both = attempt(
      {
        c1: {answer: '<html></html>', marksAwarded: 3, checkedAt: at},
        c2: {answer: '<body></body>'},
      },
      {manualPending: true},
    );
    const result = analyse(items, [...short, ...code], [both]);
    expect(stat(result, 'c1')).toMatchObject({checked: 1, toCheck: 1, averageMarks: 3});
    expect(stat(result, 'c2')).toMatchObject({checked: 0, toCheck: 1, averageMarks: null});
  });
});

describe('analyseLiveExam — the spread of marks', () => {
  it('bands Q1–Q6 by what they are worth on this paper and totals only checked papers', () => {
    const questions = [
      question('a', 'FIB', {marks: 30}),
      question('b', 'FIB', {marks: 30}),
      question('s', 'SHORT', {marks: 20}),
    ];
    const items = [item('a', 'Q1', 1), item('b', 'Q1', 2), item('s', 'Q7', 1)];
    const result = analyse(
      items,
      questions,
      [
        attempt({}, {scoreAuto: 0, manualPending: true}),
        attempt({}, {scoreAuto: 5.9, scoreTotal: 10, manualPending: false}),
        attempt({}, {scoreAuto: 6, manualPending: true}),
        attempt({}, {scoreAuto: 59, scoreTotal: 79, manualPending: false}),
        attempt({}, {scoreAuto: 60, scoreTotal: 80, manualPending: false}),
      ],
      80,
    );

    expect(result.sat).toBe(5);
    expect(result.auto.max).toBe(60);
    expect(result.auto.scored).toBe(5);
    expect(result.auto.bands.map((band) => band.count)).toEqual([2, 1, 0, 0, 0, 0, 0, 0, 0, 2]);
    expect(result.auto.bands[1]).toEqual({from: 6, to: 12, count: 1});
    expect(result.auto.average).toBeCloseTo(26.18, 2);

    expect(result.total).not.toBeNull();
    expect(result.total!.max).toBe(80);
    expect(result.total!.scored).toBe(3);
    expect(result.total!.bands.map((band) => band.count)).toEqual([0, 1, 0, 0, 0, 0, 0, 0, 0, 2]);
  });

  it('has no total distribution on a paper without Q7 or Q8', () => {
    const result = analyse([item('a', 'Q1', 1)], [question('a', 'FIB')], [attempt({})], 1);
    expect(result.total).toBeNull();
  });

  it('puts everything in the first band of a paper worth nothing, rather than dividing by zero', () => {
    expect(distribution([0, 3], 0).bands[0]!.count).toBe(2);
    expect(distribution([], 40)).toMatchObject({scored: 0, average: null});
  });
});

describe('sortQuestionRows', () => {
  const rows = [
    {order: 0, attempted: 20, percentCorrect: 80},
    {order: 1, attempted: 18, percentCorrect: 25},
    {order: 2, attempted: 15, percentCorrect: null},
    {order: 3, attempted: 20, percentCorrect: 25},
    {order: 4, attempted: 9, percentCorrect: 60},
  ];

  it('keeps paper order when nothing is sorted', () => {
    expect(sortQuestionRows(rows, null).map((row) => row.order)).toEqual([0, 1, 2, 3, 4]);
  });

  it('puts the hardest first, ties in paper order, and Q7/Q8 last either way', () => {
    expect(
      sortQuestionRows(rows, {key: 'percentCorrect', direction: 'ascending'}).map(
        (row) => row.order,
      ),
    ).toEqual([1, 3, 4, 0, 2]);
    expect(
      sortQuestionRows(rows, {key: 'percentCorrect', direction: 'descending'}).map(
        (row) => row.order,
      ),
    ).toEqual([0, 4, 1, 3, 2]);
  });

  it('sorts by how many attempted, and back into paper order', () => {
    expect(
      sortQuestionRows(rows, {key: 'attempted', direction: 'ascending'}).map((row) => row.order),
    ).toEqual([4, 2, 1, 0, 3]);
    expect(
      sortQuestionRows(rows, {key: 'label', direction: 'descending'}).map((row) => row.order),
    ).toEqual([4, 3, 2, 1, 0]);
  });

  it('colours % correct by the weak-concept thresholds', () => {
    expect([correctTone(39.9), correctTone(40), correctTone(59), correctTone(60)]).toEqual([
      'error',
      'warning',
      'warning',
      'success',
    ]);
  });
});

describe('the exports', () => {
  const tf = question('tf', 'TF', {answerKey: true});
  const mcq = question('m', 'MCQ1', {options: ['red', 'green', 'blue'], answerKey: 2});
  const short = question('s', 'SHORT', {marks: 2});
  const items = [item('tf', 'Q2', 1), item('m', 'Q3', 1), item('s', 'Q7', 1)];
  const at = new Date('2026-12-18T10:00:00Z');
  const result = analyse(
    items,
    [tf, mcq, short],
    [
      attempt(
        {
          tf: {answer: false, isCorrect: false, marksAwarded: 0},
          m: {answer: 0, isCorrect: false, marksAwarded: 0},
          s: {answer: 'an answer', marksAwarded: 1.5, checkedAt: at},
        },
        {scoreAuto: 0, scoreTotal: 1.5},
      ),
      attempt(
        {
          tf: {answer: true, isCorrect: true, marksAwarded: 1},
          m: {answer: 1, isCorrect: false, marksAwarded: 0},
          s: {answer: 'another'},
        },
        {scoreAuto: 1, manualPending: true},
      ),
      attempt({m: {answer: 0, isCorrect: false, marksAwarded: 0}}, {scoreAuto: 0, scoreTotal: 0}),
    ],
    3,
  );

  it('writes one plain row per question, blank where a figure does not apply', () => {
    const rows = analysisExportRows(result);
    expect(rows.map((row) => row.question)).toEqual(['Q2.1', 'Q3.1', 'Q7.1']);
    expect(rows[0]).toMatchObject({
      type: 'TF',
      percentCorrect: 33,
      averageMarks: 0.33,
      checked: null,
      correctAnswer: 'True',
      wrongAnswer: 'False',
      wrongCount: 1,
      otherWrong: null,
    });
    expect(rows[1]).toMatchObject({
      correctAnswer: 'blue',
      wrongAnswer: 'red',
      wrongCount: 2,
      otherWrong: 'green (1)',
    });
    expect(rows[2]).toMatchObject({
      correct: null,
      percentCorrect: null,
      averageMarks: 1.5,
      checked: '1 of 2',
      correctAnswer: '',
      wrongAnswer: null,
    });
  });

  it('adds the questions to the PDF report, over as many pages as it takes', async () => {
    const report: LiveReport = {
      title: 'Unit test 3',
      code: 'abc-defg-hij',
      paperTitle: 'Advanced JavaScript',
      totalMarks: 3,
      startedAt: at,
      endedAt: at,
      results: [],
      absentees: [],
      flags: [],
    };
    const many = {
      ...result,
      questions: Array.from({length: 80}, (_, index) => ({
        ...result.questions[1]!,
        label: `Q3.${index + 1}`,
      })),
    };
    const without = await buildLiveReportPdf(report, 'College');
    const withQuestions = await buildLiveReportPdf(report, 'College', many);
    expect(Buffer.from(withQuestions.slice(0, 5)).toString()).toBe('%PDF-');
    expect(withQuestions.length).toBeGreaterThan(without.length);
  });
});
