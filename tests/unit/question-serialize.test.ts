import {describe, expect, it} from 'vitest';
import {
  SECRET_FIELDS,
  type StoredQuestion,
  hasNoSecrets,
  toReviewQuestion,
  toStudentQuestion,
} from '../../lib/questions/serialize';
import {buildQuestionPreview} from '../../lib/importers/questions';
import {CONTEXT, GOOD, workbook} from '../helpers/question-sheets';

/**
 * Nothing a student must not see (spec §8.3, §16).
 *
 * The rule is absolute before a paper is submitted: no answer key, no accepted
 * answers, no model answer, no marking points, no explanation. Not in a prop,
 * not in a `__NEXT_DATA__` blob, not in a field the screen happens not to
 * render — a student with the console open reads whatever the server sent.
 *
 * These tests go field by field rather than snapshotting, so adding a column to
 * `Question` cannot quietly widen what goes out.
 */

function stored(overrides: Partial<StoredQuestion> = {}): StoredQuestion {
  return {
    id: 'q1',
    type: 'MCQ2',
    body: 'Which two attributes belong to the video tag?',
    options: ['controls', 'autoplay', 'align', 'bgcolor', 'cellpadding'],
    answerKey: [0, 1],
    acceptedAnswers: ['controls and autoplay'],
    modelAnswer: 'controls, autoplay',
    markingPoints: ['One right option — 1', 'The other — 1'],
    explanation: 'Both belong to the video element.',
    marks: 2,
    codeLanguage: null,
    ...overrides,
  };
}

describe('toStudentQuestion', () => {
  it('sends the question and the options, and nothing else', () => {
    const sent = toStudentQuestion(stored());

    expect(Object.keys(sent).sort()).toEqual([
      'body',
      'codeLanguage',
      'id',
      'marks',
      'options',
      'type',
    ]);
    expect(sent.options).toEqual(['controls', 'autoplay', 'align', 'bgcolor', 'cellpadding']);
  });

  it('carries none of the secret fields, under any name, at any depth', () => {
    expect(hasNoSecrets(toStudentQuestion(stored()))).toBe(true);
  });

  /**
   * A MATCH item's right item IS the answer, and its `options` holds the spare
   * right-column items the assembled Q6 needs. Sending either would hand over
   * the pairing.
   */
  it('sends no options for a match pair', () => {
    const sent = toStudentQuestion(
      stored({
        type: 'MATCH',
        body: '<marquee>',
        options: {distractors: ['Blinking text']},
        answerKey: 'Scrolling text',
      }),
    );

    expect(sent.options).toBeNull();
    expect(JSON.stringify(sent)).not.toContain('Scrolling text');
    expect(JSON.stringify(sent)).not.toContain('Blinking text');
  });

  it('sends no options for the types that have none', () => {
    for (const type of ['FIB', 'TF', 'SHORT', 'CODE'] as const) {
      expect(toStudentQuestion(stored({type, options: null})).options).toBeNull();
    }
  });

  it('keeps the code language, which the editor needs and the key does not', () => {
    const sent = toStudentQuestion(stored({type: 'CODE', options: null, codeLanguage: 'JS'}));
    expect(sent.codeLanguage).toBe('JS');
  });

  /** The whole bank, serialised, still says nothing. */
  it('strips a freshly imported workbook of every answer', () => {
    const preview = buildQuestionPreview(
      workbook({
        FIB: [GOOD.FIB],
        TF: [GOOD.TF],
        MCQ1: [GOOD.MCQ1],
        MCQ2: [GOOD.MCQ2],
        MCQ3: [GOOD.MCQ3],
        MATCH: [GOOD.MATCH],
        SHORT: [GOOD.SHORT],
        CODE: [GOOD.CODE],
      }),
      CONTEXT,
    );

    const sent = preview.questions.map((question, index) =>
      toStudentQuestion({
        id: `q${index}`,
        type: question.type,
        body: question.body,
        options: question.options,
        answerKey: question.answerKey,
        acceptedAnswers: question.acceptedAnswers,
        modelAnswer: question.modelAnswer,
        markingPoints: question.markingPoints,
        explanation: null,
        marks: question.marks,
        codeLanguage: question.codeLanguage,
      }),
    );

    expect(hasNoSecrets(sent)).toBe(true);
    const json = JSON.stringify(sent);
    expect(json).not.toContain('onclick');
    expect(json).not.toContain('Scrolling text');
    expect(json).not.toContain('One benefit stated');
    expect(json).not.toContain('<table border');
  });
});

describe('toReviewQuestion', () => {
  it('still says nothing when the answers have not been released', () => {
    const sent = toReviewQuestion(stored(), {releaseAnswers: false});
    expect(hasNoSecrets(sent)).toBe(true);
  });

  it('attaches the key once faculty release it', () => {
    const sent = toReviewQuestion(stored(), {releaseAnswers: true});

    expect(sent).toMatchObject({
      answerKey: [0, 1],
      acceptedAnswers: ['controls and autoplay'],
      explanation: 'Both belong to the video element.',
    });
  });
});

describe('hasNoSecrets', () => {
  it('finds a secret field however deeply it is buried', () => {
    expect(hasNoSecrets({sections: [{items: [{answerKey: 1}]}]})).toBe(false);
    expect(hasNoSecrets({sections: [{items: [{id: 'q1'}]}]})).toBe(true);
  });

  it('names the five fields spec §8.3 keeps back', () => {
    expect([...SECRET_FIELDS]).toEqual([
      'answerKey',
      'acceptedAnswers',
      'modelAnswer',
      'markingPoints',
      'explanation',
    ]);
  });
});
