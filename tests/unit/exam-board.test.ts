import {describe, expect, it} from 'vitest';
import {
  answerBytes,
  boardTabs,
  marksLine,
  paperIdLabel,
  rowColour,
} from '../../components/exam/board';
import {EXAM_PALETTE} from '../../components/exam/layout';
import type {
  ExamQuestionView,
  ExamSectionView,
  QuestionTypeCode,
  SectionCode,
} from '../../components/exam/types';

function q(
  id: string,
  section: SectionCode,
  type: QuestionTypeCode,
  marks: number,
  extra: Partial<ExamQuestionView> = {},
): ExamQuestionView {
  return {
    questionId: id,
    section,
    number: 1,
    type,
    body: `Question ${id}`,
    marks,
    codeLanguage: null,
    orGroup: null,
    options: null,
    answer: {kind: 'none'},
    markedReview: false,
    visited: false,
    timeSpentS: 0,
    ...extra,
  };
}

function section(code: SectionCode, questions: ExamQuestionView[]): ExamSectionView {
  return {code, name: code, questions};
}

const paper: ExamSectionView[] = [
  section('Q1', [q('f1', 'Q1', 'FIB', 1), q('f2', 'Q1', 'FIB', 1), q('f3', 'Q1', 'FIB', 1)]),
  section('Q6', [
    q('m', 'Q6', 'MATCH', 4, {
      pairs: [1, 2, 3, 4].map((n) => ({questionId: `p${n}`, left: `L${n}`, marks: 1})),
      rightColumn: ['a', 'b', 'c', 'd', 'e'],
    }),
  ]),
  section(
    'Q7',
    Array.from({length: 8}, (_, n) => q(`s${n}`, 'Q7', 'SHORT', 2)),
  ),
  section('Q8A', [
    q('a1', 'Q8A', 'CODE', 5, {orGroup: 1}),
    q('a2', 'Q8A', 'CODE', 5, {orGroup: 1}),
  ]),
  section('Q8B', [
    q('b1', 'Q8B', 'CODE', 5, {orGroup: 2}),
    q('b2', 'Q8B', 'CODE', 5, {orGroup: 2}),
  ]),
];

describe('boardTabs', () => {
  const tabs = boardTabs(paper);

  it('shows Q8A and Q8B as one Q8 tab, as the board does', () => {
    expect(tabs.map((tab) => tab.code)).toEqual(['Q1', 'Q6', 'Q7', 'Q8']);
    const q8 = tabs[3]!;
    expect(q8.sections.map((entry) => entry.code)).toEqual(['Q8A', 'Q8B']);
    expect(q8.rows.map((row) => row.label)).toEqual(['Q1', 'Q2', 'Q3', 'Q4']);
  });

  it('puts an OR line before each second option and a part line before Q8B', () => {
    const q8 = tabs[3]!;
    expect(q8.rows.map((row) => row.afterOr)).toEqual([false, true, false, true]);
    expect(q8.rows.map((row) => row.startsPart)).toEqual([null, null, 'Q8B', null]);
  });

  it('numbers each tab from 1', () => {
    expect(tabs[0]!.rows.map((row) => row.label)).toEqual(['Q1', 'Q2', 'Q3']);
  });
});

describe('marksLine', () => {
  const tabs = boardTabs(paper);

  it('counts every question of an ordinary tab', () => {
    expect(marksLine(tabs[0]!, 5)).toEqual({count: 3, each: 1, total: 3});
  });

  it('counts the pairs of a match question', () => {
    expect(marksLine(tabs[1]!, 5)).toEqual({count: 4, each: 1, total: 4});
  });

  it('counts only the Q7 answers that count', () => {
    expect(marksLine(tabs[2]!, 5)).toEqual({count: 5, each: 2, total: 10});
  });

  it('counts one option per Q8 part', () => {
    expect(marksLine(tabs[3]!, 5)).toEqual({count: 2, each: 5, total: 10});
  });
});

describe('answerBytes', () => {
  it('weighs nothing until something is written', () => {
    expect(answerBytes({a: {kind: 'none'}, b: {kind: 'text', value: '  '}})).toBe(0);
  });

  it('grows with what is written', () => {
    const one = answerBytes({a: {kind: 'text', value: 'form'}});
    const two = answerBytes({a: {kind: 'text', value: 'form'}, b: {kind: 'bool', value: false}});
    expect(one).toBeGreaterThan(0);
    expect(two).toBeGreaterThan(one);
  });
});

describe('rowColour', () => {
  it('is green once answered and red until then', () => {
    expect(rowColour({kind: 'bool', value: false})).toBe(EXAM_PALETTE.answered);
    expect(rowColour({kind: 'none'})).toBe(EXAM_PALETTE.notAnswered);
    expect(rowColour(undefined)).toBe(EXAM_PALETTE.notAnswered);
  });
});

describe('paperIdLabel', () => {
  it('names the kind of paper, or the live exam code', () => {
    expect(paperIdLabel('FULL_MOCK', null)).toBe('MOCK_PAPER');
    expect(paperIdLabel('MODEL', null)).toBe('MODEL_PAPER');
    expect(paperIdLabel('LIVE', '7kq-4m2')).toBe('7KQ-4M2');
  });
});
