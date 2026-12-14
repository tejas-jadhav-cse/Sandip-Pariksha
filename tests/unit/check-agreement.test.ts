import {describe, expect, it} from 'vitest';
import {
  type AnswerInput,
  type DisplayAnswer,
  type KeyedQuestion,
  checkShown,
  scorable,
  toCanonicalAnswer,
} from '@/lib/engine/check';
import {DEFAULT_SCORING_RULES, type ScoringRules, scoreAuto} from '@/lib/engine/score';
import {type PaperItemRef, type ViewableQuestion, buildPaperView} from '@/lib/engine/view';
import {pickBatch, SESSION_MAX} from '@/lib/practice/batch';
import {mulberry32} from '@/lib/engine/random';

/**
 * v2 §4: practice is checked in the browser with `checkShown`; the exam path
 * maps every save through `toCanonicalAnswer` and scores it with `scoreAuto`
 * at submit. These must agree on every question type, for right answers,
 * wrong ones and part-right ones — a student who sees "correct" in practice
 * must get the mark for the same answer in a mock.
 */

const bank: KeyedQuestion[] = [
  {
    id: 'fib',
    type: 'FIB',
    options: null,
    answerKey: 'Hyper Text Markup Language',
    acceptedAnswers: ['hypertext markup language'],
    marks: 1,
    explanation: 'Rule 1: no short forms.',
  },
  {
    id: 'tf',
    type: 'TF',
    options: null,
    answerKey: false,
    acceptedAnswers: [],
    marks: 1,
    explanation: null,
  },
  {
    id: 'mcq1',
    type: 'MCQ1',
    options: ['<a>', '<img>', '<p>', '<br>'],
    answerKey: 1,
    acceptedAnswers: [],
    marks: 1,
    explanation: null,
  },
  {
    id: 'mcq2',
    type: 'MCQ2',
    options: ['controls', 'autoplay', 'href', 'loop', 'alt'],
    answerKey: [0, 3],
    acceptedAnswers: [],
    marks: 2,
    explanation: null,
  },
  {
    id: 'mcq3',
    type: 'MCQ3',
    options: ['GET', 'POST', 'FETCH', 'PUT', 'SEND', 'DELETE'],
    answerKey: [0, 1, 3],
    acceptedAnswers: [],
    marks: 3,
    explanation: null,
  },
  ...['p1', 'p2', 'p3', 'p4'].map((id, index) => ({
    id,
    type: 'MATCH' as const,
    options: {distractors: ['<hr>', '<ol>']},
    answerKey: ['<b>', '<i>', '<u>', '<s>'][index]!,
    acceptedAnswers: [],
    marks: 1,
    explanation: null,
  })),
];

const bodies: Record<string, string> = {p1: 'bold', p2: 'italic', p3: 'underline', p4: 'strike'};

const viewables: ViewableQuestion[] = bank.map((question) => ({
  id: question.id,
  type: question.type,
  body: bodies[question.id] ?? `Question ${question.id}`,
  marks: question.marks,
  codeLanguage: null,
  options: question.options as ViewableQuestion['options'],
  matchRight: typeof question.answerKey === 'string' ? question.answerKey : null,
}));

const items: PaperItemRef[] = [
  {section: 'Q1', position: 1, questionId: 'fib', orGroup: null},
  {section: 'Q2', position: 1, questionId: 'tf', orGroup: null},
  {section: 'Q3', position: 1, questionId: 'mcq1', orGroup: null},
  {section: 'Q4', position: 1, questionId: 'mcq2', orGroup: null},
  {section: 'Q5', position: 1, questionId: 'mcq3', orGroup: null},
  ...['p1', 'p2', 'p3', 'p4'].map((questionId, index) => ({
    section: 'Q6' as const,
    position: index + 1,
    questionId,
    orGroup: null,
  })),
];

const byId = new Map(bank.map((question) => [question.id, question]));

/** The exam path: canonical on save, `scoreAuto` at submit. */
function serverMarks(
  inputs: readonly AnswerInput[],
  seed: number,
  rightColumn: readonly string[],
  rules: ScoringRules,
): number {
  return inputs.reduce((total, input) => {
    const question = byId.get(input.questionId)!;
    const stored = toCanonicalAnswer(input.answer, question, seed, rightColumn);
    return total + (scoreAuto(scorable(question), stored, rules)?.marksAwarded ?? 0);
  }, 0);
}

/** Display indexes of the given canonical options, for a seed. */
function displayOf(view: {options: string[] | null}, canonical: KeyedQuestion, wanted: number[]) {
  const texts = wanted.map((index) => (canonical.options as string[])[index]);
  return texts.map((text) => view.options!.indexOf(text!));
}

const RULESETS: [string, ScoringRules][] = [
  ['default rules', DEFAULT_SCORING_RULES],
  ['all-or-nothing MCQ', {...DEFAULT_SCORING_RULES, mcqPartialCredit: false}],
  ['wrong option does not zero', {...DEFAULT_SCORING_RULES, mcqWrongOptionZeroes: false}],
];

for (const seed of [1, 42, 987654]) {
  for (const [name, rules] of RULESETS) {
    describe(`browser and server agree (seed ${seed}, ${name})`, () => {
      const view = buildPaperView(seed, items, viewables).flatMap((section) => section.questions);
      const shown = (id: string) =>
        view.find((q) => q.questionId === id || q.pairs?.some((pair) => pair.questionId === id))!;

      const cases: [string, string, DisplayAnswer][] = [
        ['FIB right', 'fib', {kind: 'text', value: '  hyper   text markup LANGUAGE '}],
        ['FIB accepted', 'fib', {kind: 'text', value: 'HyperText Markup Language'}],
        ['FIB short form', 'fib', {kind: 'text', value: 'HTML'}],
        ['TF right', 'tf', {kind: 'bool', value: false}],
        ['TF wrong', 'tf', {kind: 'bool', value: true}],
        [
          'MCQ1 right',
          'mcq1',
          {kind: 'choice', indexes: displayOf(shown('mcq1'), byId.get('mcq1')!, [1])},
        ],
        [
          'MCQ1 wrong',
          'mcq1',
          {kind: 'choice', indexes: displayOf(shown('mcq1'), byId.get('mcq1')!, [2])},
        ],
        [
          'MCQ2 right',
          'mcq2',
          {kind: 'choice', indexes: displayOf(shown('mcq2'), byId.get('mcq2')!, [0, 3])},
        ],
        [
          'MCQ2 half',
          'mcq2',
          {kind: 'choice', indexes: displayOf(shown('mcq2'), byId.get('mcq2')!, [3])},
        ],
        [
          'MCQ2 one wrong',
          'mcq2',
          {kind: 'choice', indexes: displayOf(shown('mcq2'), byId.get('mcq2')!, [0, 2])},
        ],
        [
          'MCQ2 too many',
          'mcq2',
          {kind: 'choice', indexes: displayOf(shown('mcq2'), byId.get('mcq2')!, [0, 3, 4])},
        ],
        [
          'MCQ3 right',
          'mcq3',
          {kind: 'choice', indexes: displayOf(shown('mcq3'), byId.get('mcq3')!, [0, 1, 3])},
        ],
        [
          'MCQ3 two of three',
          'mcq3',
          {kind: 'choice', indexes: displayOf(shown('mcq3'), byId.get('mcq3')!, [1, 3])},
        ],
        [
          'MCQ3 one wrong',
          'mcq3',
          {kind: 'choice', indexes: displayOf(shown('mcq3'), byId.get('mcq3')!, [0, 1, 2])},
        ],
        ['nothing', 'mcq1', {kind: 'none'}],
      ];

      for (const [label, id, answer] of cases) {
        it(label, () => {
          const question = shown(id);
          const inputs = [{questionId: id, answer}];
          const browser = checkShown(question, inputs, byId, seed, rules);
          expect(browser.marksAwarded).toBe(
            serverMarks(inputs, seed, question.rightColumn ?? [], rules),
          );
        });
      }

      it('MATCH: every pairing scores the same both ways', () => {
        const match = view.find((q) => q.type === 'MATCH')!;
        const right = match.rightColumn!;
        // Right for two pairs, wrong for one, blank for the last.
        const inputs: AnswerInput[] = match.pairs!.map((pair, index) => {
          const key = byId.get(pair.questionId)!.answerKey as string;
          if (index === 3) return {questionId: pair.questionId, answer: {kind: 'none'}};
          const at = index === 2 ? right.findIndex((text) => text !== key) : right.indexOf(key);
          return {questionId: pair.questionId, answer: {kind: 'match', rightIndex: at}};
        });
        const browser = checkShown(match, inputs, byId, seed, rules);
        expect(browser.marksAwarded).toBe(serverMarks(inputs, seed, right, rules));
        expect(browser.marksAwarded).toBe(2);
        expect(browser.perQuestion).toHaveLength(4);
      });

      it('the answer it shows as right scores full marks', () => {
        for (const question of view) {
          const result = checkShown(question, [], byId, seed, rules);
          const inputs: AnswerInput[] = question.pairs
            ? result.correct.pairs!.map((pair) => ({
                questionId: pair.questionId,
                answer: {kind: 'match', rightIndex: pair.rightIndex},
              }))
            : [
                {
                  questionId: question.questionId,
                  answer:
                    result.correct.text !== undefined
                      ? {kind: 'text', value: result.correct.text}
                      : result.correct.bool !== undefined
                        ? {kind: 'bool', value: result.correct.bool}
                        : {kind: 'choice', indexes: result.correct.indexes ?? []},
                },
              ];
          const full = checkShown(question, inputs, byId, seed, rules);
          expect(full.isCorrect, question.questionId).toBe(true);
          expect(full.marksAwarded).toBe(full.marksPossible);
        }
      });
    });
  }
}

describe('picking a practice batch (v2 §4)', () => {
  const pool = [
    ...Array.from({length: 40}, (_, i) => ({
      id: `q${i}`,
      type: (['FIB', 'TF', 'MCQ1', 'MCQ2', 'MCQ3'] as const)[i % 5]!,
    })),
    ...Array.from({length: 6}, (_, i) => ({id: `m${i}`, type: 'MATCH' as const})),
  ];

  it('makes 25 displayed questions: 24 singles and one match of four pairs', () => {
    const batch = pickBatch(pool, mulberry32(7));
    const pairs = batch.filter((item) => item.section === 'Q6');
    expect(pairs).toHaveLength(4);
    expect(batch.length - pairs.length + 1).toBe(25);
    expect(new Set(batch.map((item) => item.questionId)).size).toBe(batch.length);
  });

  it('varies between sessions but never exceeds the maximum', () => {
    const a = pickBatch(pool, mulberry32(1)).map((item) => item.questionId);
    const b = pickBatch(pool, mulberry32(2)).map((item) => item.questionId);
    expect(a).not.toEqual(b);
    expect(pickBatch(pool, mulberry32(3), {size: 99}).length).toBeLessThanOrEqual(SESSION_MAX + 3);
  });

  it('leaves out a lone match pair, which is not a question', () => {
    const batch = pickBatch(
      [
        {id: 'm', type: 'MATCH'},
        {id: 'f', type: 'FIB'},
      ],
      mulberry32(1),
    );
    expect(batch.map((item) => item.questionId)).toEqual(['f']);
  });

  it('keeps the given order for mistakes', () => {
    const given = pool.slice(0, 5);
    const batch = pickBatch(given, mulberry32(1), {order: 'given'});
    expect(batch.map((item) => item.questionId)).toEqual(given.map((question) => question.id));
  });
});
