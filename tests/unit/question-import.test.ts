import {describe, expect, it} from 'vitest';
import {buildQuestionPreview, imagesIn, markingPointMarks} from '../../lib/importers/questions';
import {CONTEXT, GOOD, contextWithImages, workbook} from '../helpers/question-sheets';

/**
 * The question-bank workbook (spec §13.2).
 *
 * Every test below is a mistake a teacher can make while typing two hundred
 * questions, and every one of them has to come back as a sentence with a row
 * number in it. A question that imports with a quietly wrong answer key is met
 * by a student in an exam; one that refuses to import is met by a teacher on
 * the review screen, which is the whole point of having one.
 */

/** The first problem reported for the first bad row. */
function firstProblem(sheets: Parameters<typeof buildQuestionPreview>[0]): string {
  const preview = buildQuestionPreview(sheets, CONTEXT);
  return preview.errors[0]?.problems[0] ?? '';
}

describe('a good workbook', () => {
  it('reads one row of every type', () => {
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

    expect(preview.errors).toEqual([]);
    expect(preview.questions).toHaveLength(8);
    expect(preview.counts).toEqual({
      FIB: 1,
      TF: 1,
      MCQ1: 1,
      MCQ2: 1,
      MCQ3: 1,
      MATCH: 1,
      SHORT: 1,
      CODE: 1,
    });
  });

  /** Marks come from the blueprint, never from the file (spec §0.3). */
  it('takes each question’s marks from the stream’s blueprint', () => {
    const preview = buildQuestionPreview(
      workbook({
        FIB: [GOOD.FIB],
        MCQ2: [GOOD.MCQ2],
        MCQ3: [GOOD.MCQ3],
        MATCH: [GOOD.MATCH],
        SHORT: [GOOD.SHORT],
        CODE: [GOOD.CODE],
      }),
      CONTEXT,
    );

    const marks = Object.fromEntries(preview.questions.map((q) => [q.type, q.marks]));
    expect(marks).toEqual({FIB: 1, MCQ2: 2, MCQ3: 3, MATCH: 1, SHORT: 2, CODE: 5});
  });

  it('turns correct letters into option indexes', () => {
    const preview = buildQuestionPreview(
      workbook({MCQ1: [GOOD.MCQ1], MCQ2: [GOOD.MCQ2], MCQ3: [GOOD.MCQ3]}),
      CONTEXT,
    );

    const keys = Object.fromEntries(preview.questions.map((q) => [q.type, q.answerKey]));
    expect(keys.MCQ1).toBe(1);
    expect(keys.MCQ2).toEqual([0, 1]);
    expect(keys.MCQ3).toEqual([0, 1, 2]);
  });

  it('accepts the letters in any order and with any separator', () => {
    const preview = buildQuestionPreview(
      workbook({MCQ2: [{...GOOD.MCQ2, correct: 'E / A'}]}),
      CONTEXT,
    );
    expect(preview.errors).toEqual([]);
    expect(preview.questions[0]?.answerKey).toEqual([0, 4]);
  });

  it('reads a sheet whose headings use an alternative spelling', () => {
    const sheets = workbook({TF: [GOOD.TF]});
    const table = sheets.Q2_TF!;
    sheets.Q2_TF = {
      ...table,
      headers: table.headers.map((header) =>
        header.startsWith('Answer') ? 'True false' : header === 'Question*' ? 'Statement' : header,
      ),
    };

    const preview = buildQuestionPreview(sheets, CONTEXT);
    expect(preview.errors).toEqual([]);
    expect(preview.questions[0]?.answerKey).toBe(true);
  });

  it('carries difficulty and source, and defaults them', () => {
    const preview = buildQuestionPreview(
      workbook({
        FIB: [
          {...GOOD.FIB, difficulty: 'Hard', source: 'PYQ', pyqYear: 'March 2025'},
          {...GOOD.FIB, body: 'A second ____ question.', answer: 'onload'},
        ],
      }),
      CONTEXT,
    );

    expect(preview.questions[0]).toMatchObject({
      difficulty: 'HARD',
      source: 'PYQ',
      pyqYear: 'March 2025',
    });
    expect(preview.questions[1]).toMatchObject({difficulty: 'MEDIUM', source: 'FACULTY'});
  });

  it('skips a blank row rather than calling it a problem', () => {
    const preview = buildQuestionPreview(workbook({FIB: [GOOD.FIB, {}]}), CONTEXT);
    expect(preview.errors).toEqual([]);
    expect(preview.questions).toHaveLength(1);
  });

  it('skips an empty sheet', () => {
    const preview = buildQuestionPreview(workbook({FIB: [GOOD.FIB], MCQ3: []}), CONTEXT);
    expect(preview.errors).toEqual([]);
    expect(preview.sheets.find((sheet) => sheet.type === 'MCQ3')?.totalRows).toBe(0);
  });
});

describe('the concept', () => {
  it('refuses a code that is not in the live syllabus', () => {
    expect(firstProblem(workbook({FIB: [{...GOOD.FIB, conceptCode: 'SCI-9.9.9'}]}))).toBe(
      'Concept code “SCI-9.9.9” is not in the live syllabus',
    );
  });

  it('refuses a row with no concept at all', () => {
    expect(firstProblem(workbook({FIB: [{...GOOD.FIB, conceptCode: ''}]}))).toBe(
      'Concept code is missing',
    );
  });

  it('matches a code whatever case it is typed in', () => {
    const preview = buildQuestionPreview(
      workbook({FIB: [{...GOOD.FIB, conceptCode: 'sci-3.2.1'}]}),
      CONTEXT,
    );
    expect(preview.errors).toEqual([]);
    expect(preview.questions[0]?.conceptCode).toBe('SCI-3.2.1');
  });
});

describe('Q1 fill in the blanks', () => {
  it('wants a blank in the question', () => {
    expect(
      firstProblem(
        workbook({FIB: [{...GOOD.FIB, body: 'Name the attribute that runs a function.'}]}),
      ),
    ).toBe('The question has no blank in it — write the blank as ____');
  });

  it('wants an answer', () => {
    expect(firstProblem(workbook({FIB: [{...GOOD.FIB, answer: ''}]}))).toBe('Answer is missing');
  });

  it('keeps the accepted answers as separate lines', () => {
    const preview = buildQuestionPreview(
      workbook({FIB: [{...GOOD.FIB, acceptedAnswers: 'onClick\n ON CLICK \n\n'}]}),
      CONTEXT,
    );
    expect(preview.questions[0]?.acceptedAnswers).toEqual(['onClick', 'ON CLICK']);
  });
});

describe('Q2 true or false', () => {
  it('reads the words a teacher actually types', () => {
    const preview = buildQuestionPreview(
      workbook({
        TF: [
          {...GOOD.TF, answer: 'TRUE'},
          {...GOOD.TF, body: 'A second statement.', answer: 'f'},
          {...GOOD.TF, body: 'A third statement.', answer: 'No'},
        ],
      }),
      CONTEXT,
    );
    expect(preview.questions.map((q) => q.answerKey)).toEqual([true, false, false]);
  });

  it('refuses anything else', () => {
    expect(firstProblem(workbook({TF: [{...GOOD.TF, answer: 'maybe'}]}))).toBe(
      'Answer is “maybe”; write True or False',
    );
  });
});

describe('the multiple-choice sheets', () => {
  it('wants every required option filled', () => {
    expect(firstProblem(workbook({MCQ2: [{...GOOD.MCQ2, optionE: ''}]}))).toBe(
      'Option E is missing',
    );
  });

  it('takes Q4’s sixth option when it is there, and does not mind when it is not', () => {
    const preview = buildQuestionPreview(
      workbook({MCQ2: [{...GOOD.MCQ2, optionF: 'valign'}]}),
      CONTEXT,
    );
    expect(preview.errors).toEqual([]);
    expect(preview.questions[0]?.options).toHaveLength(6);
  });

  it('counts the correct letters against the type', () => {
    expect(firstProblem(workbook({MCQ2: [{...GOOD.MCQ2, correct: 'A'}]}))).toBe(
      'Correct names 1 letter; a MCQ2 question needs 2',
    );
    expect(firstProblem(workbook({MCQ3: [{...GOOD.MCQ3, correct: 'A,B'}]}))).toBe(
      'Correct names 2 letters; a MCQ3 question needs 3',
    );
  });

  it('refuses a letter that is not an option letter', () => {
    expect(firstProblem(workbook({MCQ1: [{...GOOD.MCQ1, correct: 'Z'}]}))).toBe(
      'Correct names “Z”, which is not an option letter',
    );
  });

  it('refuses a letter whose option is empty', () => {
    const problems = buildQuestionPreview(
      workbook({MCQ2: [{...GOOD.MCQ2, optionE: '', correct: 'A,E'}]}),
      CONTEXT,
    ).errors[0]?.problems;
    expect(problems).toContain('Correct names E, but Option E is empty');
  });

  it('refuses the same letter twice', () => {
    const problems = buildQuestionPreview(
      workbook({MCQ2: [{...GOOD.MCQ2, correct: 'A,A'}]}),
      CONTEXT,
    ).errors[0]?.problems;
    expect(problems).toContain('Correct names the same letter twice');
  });

  /** Two identical options make the key ambiguous however it is marked. */
  it('refuses two options with the same text', () => {
    const problems = buildQuestionPreview(
      workbook({MCQ2: [{...GOOD.MCQ2, optionC: 'controls'}]}),
      CONTEXT,
    ).errors[0]?.problems;
    expect(problems).toContain('Two options are both “controls”');
  });
});

describe('Q6, which is one row per pair (D-16)', () => {
  it('stores the left item as the question and the right item as the key', () => {
    const preview = buildQuestionPreview(workbook({MATCH: [GOOD.MATCH]}), CONTEXT);
    expect(preview.questions[0]).toMatchObject({
      body: '<marquee>',
      answerKey: 'Scrolling text',
      options: {distractors: ['Blinking text']},
      marks: 1,
    });
  });

  it('takes four pairs as four bank items, not one question', () => {
    const preview = buildQuestionPreview(
      workbook({
        MATCH: [
          GOOD.MATCH,
          {...GOOD.MATCH, body: '<blink>', rightItem: 'Blinking text'},
          {...GOOD.MATCH, body: '<hr>', rightItem: 'A horizontal line'},
          {...GOOD.MATCH, body: '<br>', rightItem: 'A line break'},
        ],
      }),
      CONTEXT,
    );
    expect(preview.errors).toEqual([]);
    expect(preview.questions).toHaveLength(4);
    expect(preview.questions.every((question) => question.marks === 1)).toBe(true);
  });

  it('wants both halves of the pair', () => {
    expect(firstProblem(workbook({MATCH: [{...GOOD.MATCH, rightItem: ''}]}))).toBe(
      'Right item is missing',
    );
    expect(firstProblem(workbook({MATCH: [{...GOOD.MATCH, body: ''}]}))).toBe(
      'Left item is missing',
    );
  });

  it('leaves options null when the pair brings no spare items', () => {
    const preview = buildQuestionPreview(
      workbook({MATCH: [{...GOOD.MATCH, distractors: ''}]}),
      CONTEXT,
    );
    expect(preview.questions[0]?.options).toBeNull();
  });
});

describe('the hand-checked sheets', () => {
  it('wants the marking points to add up to the question’s marks', () => {
    expect(
      firstProblem(workbook({SHORT: [{...GOOD.SHORT, markingPoints: 'One benefit stated — 1'}]})),
    ).toBe('Marking points add up to 1; this question is worth 2');
  });

  it('accepts half marks', () => {
    const preview = buildQuestionPreview(
      workbook({
        SHORT: [{...GOOD.SHORT, markingPoints: 'Definition — 1.5\nExample — 0.5'}],
      }),
      CONTEXT,
    );
    expect(preview.errors).toEqual([]);
  });

  it('refuses a point with no marks on the end', () => {
    expect(
      firstProblem(
        workbook({SHORT: [{...GOOD.SHORT, markingPoints: 'Definition stated\nExample — 1'}]}),
      ),
    ).toBe('Marking point “Definition stated” does not end in a number of marks');
  });

  it('reads HTML and JavaScript however they are spelled', () => {
    const preview = buildQuestionPreview(
      workbook({
        CODE: [
          {...GOOD.CODE, language: 'html'},
          {...GOOD.CODE, body: 'Write a JavaScript function.', language: 'JavaScript'},
        ],
      }),
      CONTEXT,
    );
    expect(preview.questions.map((q) => q.codeLanguage)).toEqual(['HTML', 'JS']);
  });

  it('refuses a language that is neither', () => {
    expect(firstProblem(workbook({CODE: [{...GOOD.CODE, language: 'PHP'}]}))).toBe(
      'Language is “PHP”; write HTML or JS',
    );
  });

  it('wants a model answer', () => {
    expect(firstProblem(workbook({SHORT: [{...GOOD.SHORT, modelAnswer: ''}]}))).toBe(
      'Model answer is missing',
    );
  });
});

describe('the file disagreeing with itself', () => {
  it('reports the same question typed twice', () => {
    const preview = buildQuestionPreview(workbook({FIB: [GOOD.FIB, GOOD.FIB]}), CONTEXT);
    expect(preview.questions).toHaveLength(1);
    expect(preview.errors[0]?.problems[0]).toBe('The same question is already on row 2');
  });

  it('does not mind the same text on two different concepts', () => {
    const preview = buildQuestionPreview(
      workbook({FIB: [GOOD.FIB, {...GOOD.FIB, conceptCode: 'SCI-1.1.1'}]}),
      CONTEXT,
    );
    expect(preview.errors).toEqual([]);
  });

  it('says it once when a whole column is missing, not on every row', () => {
    const sheets = workbook({FIB: [GOOD.FIB, GOOD.FIB, GOOD.FIB]});
    const table = sheets.Q1_FIB!;
    const at = table.headers.indexOf('Answer*');
    sheets.Q1_FIB = {
      headers: table.headers.filter((_, index) => index !== at),
      rows: table.rows.map((row) => row.filter((_, index) => index !== at)),
      rowNumbers: table.rowNumbers,
    };

    const preview = buildQuestionPreview(sheets, CONTEXT);
    expect(preview.errors).toEqual([]);
    expect(preview.sheets[0]?.missingColumns).toEqual(['Answer*']);
    expect(preview.sheets[0]?.errors).toBe(3);
  });

  it('names a sheet it does not recognise rather than ignoring it quietly', () => {
    const sheets = workbook({FIB: [GOOD.FIB]});
    sheets['My notes'] = {headers: ['a', 'b'], rows: [['1', '2']], rowNumbers: [2]};

    const preview = buildQuestionPreview(sheets, CONTEXT);
    expect(preview.ignoredSheets).toEqual(['My notes']);
  });

  it('does not name an empty sheet it does not recognise', () => {
    const sheets = workbook({FIB: [GOOD.FIB]});
    sheets['Read me'] = {headers: ['Question bank'], rows: [], rowNumbers: []};

    expect(buildQuestionPreview(sheets, CONTEXT).ignoredSheets).toEqual([]);
  });
});

describe('pictures', () => {
  it('finds the names a body refers to', () => {
    expect(imagesIn('Study ![](table.png) and ![the plan](plan.jpg) then answer.')).toEqual([
      'table.png',
      'plan.jpg',
    ]);
  });

  it('reports a picture the ZIP does not have', () => {
    const sheets = workbook({
      FIB: [{...GOOD.FIB, body: 'Look at ![](diagram.png): the ____ tag is used.'}],
    });

    const preview = buildQuestionPreview(sheets, contextWithImages(['other.png']));
    expect(preview.images.missing).toEqual(['diagram.png']);
    expect(preview.images.unused).toEqual(['other.png']);
    // Not a row problem: one sentence about a forgotten ZIP beats forty
    // broken rows.
    expect(preview.errors).toEqual([]);
  });

  it('matches a picture inside a folder in the ZIP', () => {
    const sheets = workbook({
      FIB: [{...GOOD.FIB, body: 'Look at ![](diagram.png): the ____ tag is used.'}],
    });

    const preview = buildQuestionPreview(sheets, contextWithImages(['images/Diagram.PNG']));
    expect(preview.images.missing).toEqual([]);
  });
});

describe('markingPointMarks', () => {
  it('splits on the last dash, so the text may contain one', () => {
    expect(markingPointMarks('Opens and closes the tag — 1')).toBe(1);
    expect(markingPointMarks('Uses alt+p — not alt p — 0.5')).toBe(0.5);
    expect(markingPointMarks('Plain hyphen - 2')).toBe(2);
  });

  it('is null when there is no number on the end', () => {
    expect(markingPointMarks('Definition stated')).toBeNull();
  });
});
