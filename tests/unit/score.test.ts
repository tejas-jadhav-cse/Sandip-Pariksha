import {describe, expect, it} from 'vitest';
import type {QuestionTypeCode} from '../../lib/questions/definition';
import {
  DEFAULT_SCORING_RULES,
  type ScorableQuestion,
  type ScoringRules,
  acceptedSpellings,
  countedCodeAnswer,
  countedShortAnswers,
  isAttempted,
  isAutoChecked,
  multiChoiceScore,
  normalise,
  scoreAuto,
} from '../../lib/engine/score';

/**
 * Scoring and normalisation (spec §9).
 *
 * The board's answer-writing instructions (spec §2.2) are the whole point of
 * the normaliser, and they cut both ways: "ALT + P" and "alt+p" are the same
 * answer, and "HTML" is not an answer to a question whose answer is "Hyper
 * Text Markup Language". Marking the second one right would teach a student a
 * habit the board fails them for, so the strictness is tested as carefully as
 * the leniency.
 */

function question(
  type: QuestionTypeCode,
  answerKey: unknown,
  marks: number,
  acceptedAnswers: string[] = [],
): ScorableQuestion {
  return {type, answerKey, acceptedAnswers, marks};
}

const rules = (over: Partial<ScoringRules> = {}): ScoringRules => ({
  ...DEFAULT_SCORING_RULES,
  ...over,
});

describe('normalise — what the board says is the same answer', () => {
  it('ignores case (rule 6)', () => {
    expect(normalise('ONCLICK')).toBe(normalise('onclick'));
    expect(normalise('Hyper Text Markup Language')).toBe('hyper text markup language');
  });

  it('ignores spacing around a plus, so alt+p survives being typed (rule 7)', () => {
    expect(normalise('alt + p')).toBe('alt+p');
    expect(normalise('ALT+P')).toBe('alt+p');
    expect(normalise(' alt  +  p ')).toBe('alt+p');
  });

  it('ignores spacing inside a tag (rule 2)', () => {
    expect(normalise('< form >')).toBe('<form>');
    expect(normalise('<form >')).toBe('<form>');
    expect(normalise('</ body>')).toBe('</body>');
  });

  it('collapses runs of whitespace and trims the ends', () => {
    expect(normalise('  search   engine  optimization ')).toBe('search engine optimization');
    expect(normalise('line\nbreak')).toBe('line break');
  });

  it('folds the compatibility forms a paste can bring in', () => {
    // A full-width colon or a non-breaking space from a PDF must not change
    // whether an answer is right.
    expect(normalise('ＯＮＣＬＩＣＫ')).toBe('onclick');
    expect(normalise('alt + p')).toBe('alt+p');
  });

  it('drops a trailing full stop from a sentence', () => {
    expect(normalise('it caches the page.')).toBe('it caches the page');
  });

  it('keeps the dot on a file extension (rule 5)', () => {
    expect(normalise('.jpg')).toBe('.jpg');
    expect(normalise('.JPG')).toBe('.jpg');
  });

  it('leaves the trailing stop alone when the setting is off', () => {
    expect(normalise('it caches the page.', {ignoreTrailingPunctuation: false})).toBe(
      'it caches the page.',
    );
  });
});

describe('normalise — what the board says is NOT the same answer', () => {
  it('does not expand an abbreviation (rule 1)', () => {
    expect(normalise('html')).not.toBe(normalise('hyper text markup language'));
  });

  it('does not turn a word into a digit (rule 3)', () => {
    expect(normalise('six')).not.toBe(normalise('6'));
  });

  it('does not turn a word into a symbol (rule 4)', () => {
    expect(normalise('hash')).not.toBe(normalise('#'));
  });

  it('does not add the brackets a tag needs (rule 2)', () => {
    expect(normalise('form')).not.toBe(normalise('<form>'));
  });

  it('does not add the dot an extension needs (rule 5)', () => {
    expect(normalise('jpg')).not.toBe(normalise('.jpg'));
  });
});

describe('Q1 — fill in the blanks', () => {
  const tag = question('FIB', '<form>', 1);

  it('is one mark or none', () => {
    expect(scoreAuto(tag, '<form>')).toEqual({marksAwarded: 1, isCorrect: true});
    expect(scoreAuto(tag, '<fieldset>')).toEqual({marksAwarded: 0, isCorrect: false});
  });

  it('accepts the same answer typed loosely', () => {
    expect(scoreAuto(tag, '  < FORM > ')?.isCorrect).toBe(true);
  });

  it('refuses the short form unless a teacher allowed it', () => {
    const long = question('FIB', 'Hyper Text Markup Language', 1);
    expect(scoreAuto(long, 'HTML')?.isCorrect).toBe(false);

    const allowed = question('FIB', 'Hyper Text Markup Language', 1, ['HTML']);
    expect(scoreAuto(allowed, 'html')?.isCorrect).toBe(true);
  });

  it('scores nothing for an empty box', () => {
    expect(scoreAuto(tag, '')).toEqual({marksAwarded: 0, isCorrect: false});
    expect(scoreAuto(tag, '   ')).toEqual({marksAwarded: 0, isCorrect: false});
    expect(scoreAuto(tag, null)).toEqual({marksAwarded: 0, isCorrect: false});
  });

  it('lists the key first among the spellings it will take', () => {
    expect(acceptedSpellings(question('FIB', 'a', 1, ['b', 'c']))).toEqual(['a', 'b', 'c']);
  });
});

describe('Q2 — true or false', () => {
  const yes = question('TF', true, 1);

  it('is exact', () => {
    expect(scoreAuto(yes, true)).toEqual({marksAwarded: 1, isCorrect: true});
    expect(scoreAuto(yes, false)).toEqual({marksAwarded: 0, isCorrect: false});
  });

  it('reads the string form an old draft may have stored', () => {
    expect(scoreAuto(yes, 'true')?.isCorrect).toBe(true);
    expect(scoreAuto(yes, 'False')?.isCorrect).toBe(false);
  });

  it('scores nothing when nothing was ticked', () => {
    expect(scoreAuto(yes, null)).toEqual({marksAwarded: 0, isCorrect: false});
  });
});

describe('Q3 — one correct answer', () => {
  const q = question('MCQ1', 2, 1);

  it('is exact', () => {
    expect(scoreAuto(q, 2)).toEqual({marksAwarded: 1, isCorrect: true});
    expect(scoreAuto(q, 1)).toEqual({marksAwarded: 0, isCorrect: false});
    expect(scoreAuto(q, null)).toEqual({marksAwarded: 0, isCorrect: false});
  });
});

describe('Q4 — two correct answers, two marks', () => {
  const q = question('MCQ2', [1, 3], 2);

  it('gives both marks for both right options', () => {
    expect(scoreAuto(q, [1, 3])).toEqual({marksAwarded: 2, isCorrect: true});
    expect(scoreAuto(q, [3, 1])).toEqual({marksAwarded: 2, isCorrect: true});
  });

  it('gives one mark for one right option and no wrong one', () => {
    expect(scoreAuto(q, [1])).toEqual({marksAwarded: 1, isCorrect: false});
  });

  it('gives nothing when one of the chosen options is wrong', () => {
    // Spec §9.2: a wrong option anywhere zeroes the question.
    expect(scoreAuto(q, [1, 2])).toEqual({marksAwarded: 0, isCorrect: false});
    expect(scoreAuto(q, [0])).toEqual({marksAwarded: 0, isCorrect: false});
  });

  it('gives nothing for more options than the question allows', () => {
    expect(scoreAuto(q, [1, 3, 0])).toEqual({marksAwarded: 0, isCorrect: false});
  });

  it('ignores a repeated selection rather than counting it twice', () => {
    expect(multiChoiceScore(q, [1, 1], rules())).toEqual({marksAwarded: 1, isCorrect: false});
  });

  it('scores nothing for no selection', () => {
    expect(scoreAuto(q, [])).toEqual({marksAwarded: 0, isCorrect: false});
    expect(scoreAuto(q, null)).toEqual({marksAwarded: 0, isCorrect: false});
  });

  it('can be set to mark a wrong option leniently', () => {
    // The super admin owns this (spec §9.2); the default is the strict rule.
    const lenient = rules({mcqWrongOptionZeroes: false});
    expect(multiChoiceScore(q, [1, 2], lenient)).toEqual({marksAwarded: 1, isCorrect: false});
  });

  it('can be set to all-or-nothing', () => {
    const whole = rules({mcqPartialCredit: false});
    expect(multiChoiceScore(q, [1], whole)).toEqual({marksAwarded: 0, isCorrect: false});
    expect(multiChoiceScore(q, [1, 3], whole)).toEqual({marksAwarded: 2, isCorrect: true});
  });
});

describe('Q5 — three correct answers, three marks', () => {
  const q = question('MCQ3', [0, 2, 4], 3);

  it('gives one mark per correct option', () => {
    expect(scoreAuto(q, [0, 2, 4])).toEqual({marksAwarded: 3, isCorrect: true});
    expect(scoreAuto(q, [0, 2])).toEqual({marksAwarded: 2, isCorrect: false});
    expect(scoreAuto(q, [4])).toEqual({marksAwarded: 1, isCorrect: false});
  });

  it('gives nothing when one of the three is wrong', () => {
    expect(scoreAuto(q, [0, 2, 3])).toEqual({marksAwarded: 0, isCorrect: false});
  });

  it('gives nothing for a fourth selection', () => {
    expect(scoreAuto(q, [0, 2, 4, 1])).toEqual({marksAwarded: 0, isCorrect: false});
  });
});

describe('Q6 — one pair, one mark', () => {
  const q = question('MATCH', 'Hyper Text Markup Language', 1);

  it('compares the right item as text, not as a position', () => {
    // The right column is shuffled per attempt (spec §8.2), so a position
    // would stop meaning anything the moment the seed changed.
    expect(scoreAuto(q, 'Hyper Text Markup Language')).toEqual({marksAwarded: 1, isCorrect: true});
    expect(scoreAuto(q, 'hyper text markup language')?.isCorrect).toBe(true);
    expect(scoreAuto(q, 'Cascading Style Sheets')).toEqual({marksAwarded: 0, isCorrect: false});
  });

  it('scores nothing for a pair left unmatched', () => {
    expect(scoreAuto(q, null)).toEqual({marksAwarded: 0, isCorrect: false});
  });
});

describe('Q7 and Q8 — the ones a teacher marks', () => {
  it('are not scored by the machine, and are not scored zero either', () => {
    expect(scoreAuto(question('SHORT', null, 2), 'An answer.')).toBeNull();
    expect(scoreAuto(question('CODE', null, 5), '<html></html>')).toBeNull();
  });

  it('are the only two types that wait for a person', () => {
    const types: QuestionTypeCode[] = ['FIB', 'TF', 'MCQ1', 'MCQ2', 'MCQ3', 'MATCH'];
    expect(types.every(isAutoChecked)).toBe(true);
    expect(isAutoChecked('SHORT')).toBe(false);
    expect(isAutoChecked('CODE')).toBe(false);
  });
});

describe('no negative marking', () => {
  it('never takes a mark away, whatever the answer', () => {
    const everything: [ScorableQuestion, unknown][] = [
      [question('FIB', 'x', 1), 'completely wrong'],
      [question('TF', true, 1), false],
      [question('MCQ1', 0, 1), 3],
      [question('MCQ2', [1, 2], 2), [0, 3]],
      [question('MCQ3', [0, 1, 2], 3), [3, 4, 5]],
      [question('MATCH', 'a', 1), 'b'],
    ];
    for (const [q, answer] of everything) {
      expect(scoreAuto(q, answer as never)?.marksAwarded).toBe(0);
    }
  });
});

describe('which Q7 answers count', () => {
  const answer = (position: number, attempted: boolean, marksAwarded: number | null = null) => ({
    questionId: `q${position}`,
    position,
    attempted,
    marksAwarded,
  });

  it('counts everything when a student attempted five or fewer', () => {
    const responses = [answer(1, true), answer(2, true), answer(3, false), answer(4, true)];
    expect(countedShortAnswers(responses, 5)).toEqual(['q1', 'q2', 'q4']);
  });

  it('counts the first five attempted, in section order, when there are more', () => {
    const responses = [1, 2, 3, 4, 5, 6, 7, 8].map((position) => answer(position, true));
    expect(countedShortAnswers(responses, 5)).toEqual(['q1', 'q2', 'q3', 'q4', 'q5']);
  });

  it('skips the ones left blank when it picks the first five', () => {
    const responses = [
      answer(1, false),
      answer(2, true),
      answer(3, false),
      answer(4, true),
      answer(5, true),
      answer(6, true),
      answer(7, true),
      answer(8, true),
    ];
    expect(countedShortAnswers(responses, 5)).toEqual(['q2', 'q4', 'q5', 'q6', 'q7']);
  });

  it('reads them in section order, not the order they arrived', () => {
    const responses = [answer(8, true), answer(2, true), answer(5, true)];
    expect(countedShortAnswers(responses, 2)).toEqual(['q2', 'q5']);
  });

  it('can be set to count the best five instead', () => {
    // Flagged in TODO.md to confirm against the current board scheme; the
    // setting exists so the answer does not need a release (spec §9.2).
    const responses = [
      answer(1, true, 0),
      answer(2, true, 2),
      answer(3, true, 1),
      answer(4, true, 2),
      answer(5, true, 0.5),
      answer(6, true, 2),
    ];
    expect(countedShortAnswers(responses, 5, rules({q7Counted: 'BEST'}))).toEqual([
      'q2',
      'q4',
      'q6',
      'q3',
      'q5',
    ]);
  });

  it('counts nothing when nothing was attempted', () => {
    expect(countedShortAnswers([answer(1, false), answer(2, false)], 5)).toEqual([]);
  });
});

describe('which Q8 option counts', () => {
  const option = (position: number, attempted: boolean, marksAwarded: number | null = null) => ({
    questionId: `o${position}`,
    position,
    attempted,
    marksAwarded,
  });

  it('counts the only one attempted', () => {
    expect(countedCodeAnswer([option(1, true, 3), option(2, false)])).toBe('o1');
    expect(countedCodeAnswer([option(1, false), option(2, true, 1)])).toBe('o2');
  });

  it('counts the better of two, not the first', () => {
    // A student who tried option 1, got stuck and did option 2 instead should
    // not be punished for leaving the first on the page (spec §9.2).
    expect(countedCodeAnswer([option(1, true, 1), option(2, true, 4)])).toBe('o2');
    expect(countedCodeAnswer([option(1, true, 4), option(2, true, 1)])).toBe('o1');
  });

  it('falls back to the first when both are worth the same', () => {
    expect(countedCodeAnswer([option(2, true, 3), option(1, true, 3)])).toBe('o1');
  });

  it('counts nothing when the part was left alone', () => {
    expect(countedCodeAnswer([option(1, false), option(2, false)])).toBeNull();
    expect(countedCodeAnswer([])).toBeNull();
  });

  it('takes an unmarked attempt as worth nothing yet, not as unattempted', () => {
    expect(countedCodeAnswer([option(1, true, null), option(2, true, null)])).toBe('o1');
  });
});

describe('whether a student answered at all', () => {
  it('reads an empty box as unanswered', () => {
    expect(isAttempted('')).toBe(false);
    expect(isAttempted('   ')).toBe(false);
    expect(isAttempted(null)).toBe(false);
    expect(isAttempted([])).toBe(false);
  });

  it('reads anything else as answered, including false and zero', () => {
    expect(isAttempted('x')).toBe(true);
    expect(isAttempted(false)).toBe(true);
    expect(isAttempted(0)).toBe(true);
    expect(isAttempted([0])).toBe(true);
  });
});
