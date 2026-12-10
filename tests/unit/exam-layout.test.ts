import {describe, expect, it} from 'vitest';
import {EXAM_PALETTE, PALETTE_LOOK, formatClock, paletteStatus} from '../../components/exam/layout';
import {isAnswered, emptyAnswer} from '../../components/exam/types';
import type {ExamQuestionView} from '../../components/exam/types';

/**
 * The palette and the clock (spec §10.1, §10.3).
 *
 * Small pure functions, and the only ones on the exam screen a student's
 * marks depend on being right: a question drawn green when it is empty is a
 * question they will not go back to.
 */

describe('the palette', () => {
  it('is green only when there is an answer', () => {
    expect(paletteStatus({answered: true, markedReview: false, visited: true})).toBe('answered');
    expect(paletteStatus({answered: false, markedReview: false, visited: true})).toBe(
      'notAnswered',
    );
  });

  it('separates "not answered" from "never opened"', () => {
    // The board's own palette does, and a student plans the last ten minutes
    // around which questions they have not even seen.
    expect(paletteStatus({answered: false, markedReview: false, visited: false})).toBe(
      'notVisited',
    );
  });

  it('says when a marked answer will still be evaluated', () => {
    expect(paletteStatus({answered: true, markedReview: true, visited: true})).toBe(
      'answeredMarked',
    );
    expect(paletteStatus({answered: false, markedReview: true, visited: true})).toBe('marked');
  });

  it('uses the spec §10.3 colours and gives each status its own shape', () => {
    expect(PALETTE_LOOK.answered.background).toBe(EXAM_PALETTE.answered);
    expect(PALETTE_LOOK.notAnswered.background).toBe(EXAM_PALETTE.notAnswered);
    expect(PALETTE_LOOK.notVisited.background).toBe(EXAM_PALETTE.notVisited);
    expect(PALETTE_LOOK.marked.background).toBe(EXAM_PALETTE.marked);

    // Square for the unmarked three, circle for the marked two: roughly one
    // boy in twelve cannot tell the green from the red.
    expect(PALETTE_LOOK.answered.radius).not.toBe(PALETTE_LOOK.marked.radius);
    expect(PALETTE_LOOK.answeredMarked.ring).toContain(EXAM_PALETTE.answeredMarkedRing);
    expect(PALETTE_LOOK.marked.ring).toBeNull();
  });
});

describe('the clock', () => {
  it('reads hh:mm:ss, the way the board prints it', () => {
    expect(formatClock(150 * 60)).toBe('02:30:00');
    expect(formatClock(6443)).toBe('01:47:23');
    expect(formatClock(59)).toBe('00:00:59');
    expect(formatClock(0)).toBe('00:00:00');
  });

  it('never goes negative', () => {
    expect(formatClock(-30)).toBe('00:00:00');
  });
});

describe('whether a control has an answer in it', () => {
  const question = (type: ExamQuestionView['type']): ExamQuestionView => ({
    questionId: 'q1',
    section: 'Q1',
    number: 1,
    type,
    body: '',
    marks: 1,
    codeLanguage: null,
    orGroup: null,
    options: null,
    answer: {kind: 'none'},
    markedReview: false,
    visited: false,
    timeSpentS: 0,
  });

  it('reads an untouched true-or-false as unanswered', () => {
    // Not `{kind: 'bool', value: false}`: that once marked all ten Q2
    // questions answered before the student had opened the section.
    expect(isAnswered(emptyAnswer(question('TF')))).toBe(false);
  });

  it('reads a deliberate False as answered', () => {
    expect(isAnswered({kind: 'bool', value: false})).toBe(true);
  });

  it('reads whitespace as unanswered', () => {
    expect(isAnswered({kind: 'text', value: '   '})).toBe(false);
    expect(isAnswered({kind: 'text', value: '<form>'})).toBe(true);
  });

  it('reads an empty selection and an empty match as unanswered', () => {
    expect(isAnswered({kind: 'choice', indexes: []})).toBe(false);
    expect(isAnswered({kind: 'choice', indexes: [0]})).toBe(true);
    expect(isAnswered({kind: 'match', picks: {a: null, b: null}})).toBe(false);
    expect(isAnswered({kind: 'match', picks: {a: null, b: 2}})).toBe(true);
  });
});
