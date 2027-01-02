import {describe, expect, it} from 'vitest';
import {fitsExam} from '../../components/exam/device';
import {EXAM_PALETTE, paletteShadow} from '../../components/exam/layout';
import {
  questionLabel,
  requiredIn,
  tallyPaper,
  tallySection,
} from '../../components/exam/progress';
import {crossedMark, secondsLeftOn, submitRetryDelay} from '../../components/exam/timing';
import type {ExamAnswer} from '../../components/exam/types';
import type {SectionCode} from '../../lib/engine/blueprint';
import {awaitingStart, isWarning, weakestOf} from '../../lib/attempts/exam';
import {manualPendingAtSubmit} from '../../lib/attempts/service';
import {DEFAULT_SCORING_RULES} from '../../lib/engine/score';
import {customSelectionOf, sameSelection, secondsLeft} from '../../lib/attempts/open';
import {toHistoryRow} from '../../lib/attempts/tests-catalogue';
import {isMiss, reviewVerdict} from '../../components/exam/review-types';

/**
 * The exam flow fixes of the 19 Dec 2026 UI review: who may sit a paper,
 * when its clock starts, what it still needs, and how the screen counts down.
 */

describe('the device check', () => {
  const lab = {screenWidth: 1366, screenHeight: 768, coarsePointer: false, finePointer: true};

  it('lets a lab PC in, whatever its window measures', () => {
    // A maximised browser on this screen has ~650 px of page height; the
    // screen is what counts, because the paper opens in full screen.
    expect(fitsExam(lab)).toBe(true);
    expect(fitsExam({...lab, screenWidth: 1024, screenHeight: 768})).toBe(true);
  });

  it('turns away a small screen', () => {
    expect(fitsExam({...lab, screenWidth: 1280, screenHeight: 720})).toBe(false);
    expect(fitsExam({...lab, screenWidth: 800, screenHeight: 1280})).toBe(false);
  });

  it('turns away a touch-primary device however big', () => {
    expect(fitsExam({...lab, screenWidth: 1366, coarsePointer: true, finePointer: false})).toBe(
      false,
    );
    expect(fitsExam({...lab, finePointer: false})).toBe(false);
  });
});

describe('when the clock starts', () => {
  it('waits for Start on a self-started timed paper', () => {
    expect(awaitingStart({liveExamId: null, deadlineAt: null}, {durationMin: 150})).toBe(true);
  });

  it('has started once there is a deadline', () => {
    expect(awaitingStart({liveExamId: null, deadlineAt: new Date()}, {durationMin: 150})).toBe(
      false,
    );
  });

  it('never waits on a live exam (the teacher starts it) or an untimed paper', () => {
    expect(awaitingStart({liveExamId: 'live-1', deadlineAt: null}, {durationMin: 150})).toBe(false);
    expect(awaitingStart({liveExamId: null, deadlineAt: null}, {durationMin: null})).toBe(false);
    expect(awaitingStart({liveExamId: null, deadlineAt: null}, {durationMin: 0})).toBe(false);
  });
});

describe('integrity warnings', () => {
  it('counts leaving full screen once, not again on the way back', () => {
    expect(isWarning({type: 'FULLSCREEN_EXIT'}, true)).toBe(true);
    expect(
      isWarning({type: 'FULLSCREEN_EXIT', durationMs: 4_000, meta: {returned: true}}, true),
    ).toBe(false);
  });

  it('counts nothing when integrity is off, and never a copy', () => {
    expect(isWarning({type: 'TAB_SWITCH'}, false)).toBe(false);
    expect(isWarning({type: 'COPY'}, true)).toBe(false);
    expect(isWarning({type: 'DEVTOOLS'}, true)).toBe(true);
  });
});

/** A section of `shown` questions with ids `${code}-1` … */
function section(code: SectionCode, shown: number) {
  return {
    code,
    questions: Array.from({length: shown}, (_, index) => ({questionId: `${code}-${index + 1}`})),
  };
}

const text = (value: string): ExamAnswer => ({kind: 'text', value});

describe('what a paper still needs', () => {
  it('requires every question, five of Q7 and one option per Q8 part', () => {
    expect(requiredIn(section('Q1', 10), 5)).toBe(10);
    expect(requiredIn(section('Q7', 8), 5)).toBe(5);
    expect(requiredIn(section('Q7', 3), 5)).toBe(3); // a custom mock's short Q7
    expect(requiredIn(section('Q8A', 2), 5)).toBe(1);
    expect(requiredIn(section('Q8B', 1), 5)).toBe(1);
  });

  it('calls a Q7 with five answers complete, and the other three optional', () => {
    const q7 = section('Q7', 8);
    const answers = Object.fromEntries(
      q7.questions.slice(0, 5).map((question) => [question.questionId, text('an answer')]),
    );
    const tally = tallySection(q7, answers, {}, {}, 5);
    expect(tally).toMatchObject({answered: 5, required: 5, missing: 0, optionalBlank: 3});
  });

  it('calls a Q8 part with one option answered complete', () => {
    const tally = tallySection(section('Q8A', 2), {'Q8A-2': text('<p>')}, {}, {}, 5);
    expect(tally).toMatchObject({answered: 1, required: 1, missing: 0, optionalBlank: 1});
  });

  it('counts a missing answer as "not answered" once its question was opened', () => {
    const tally = tallySection(section('Q8A', 2), {}, {}, {'Q8A-1': true}, 5);
    expect(tally).toMatchObject({missing: 1, missingVisited: 1, missingNotVisited: 0});
  });

  it('adds up a complete paper with no missing answers', () => {
    const sections = [section('Q1', 2), section('Q7', 8), section('Q8A', 2), section('Q8B', 2)];
    const answers: Record<string, ExamAnswer> = {
      'Q1-1': text('<form>'),
      'Q1-2': text('6'),
      'Q8A-1': text('<html>'),
      'Q8B-2': text('alert(1)'),
    };
    for (const id of ['Q7-1', 'Q7-2', 'Q7-3', 'Q7-4', 'Q7-5']) answers[id] = text('answer');
    const tally = tallyPaper(sections, answers, {}, {}, 5);
    expect(tally.missing).toBe(0);
    expect(tally.optionalBlank).toBe(5); // three spare Q7s, two unused OR options
    expect(tally.answered).toBe(9);
  });
});

describe('question numbers', () => {
  it('numbers ordinary questions from 1', () => {
    expect(questionLabel('Q4', 2, 0)).toEqual({number: '3', option: null, short: '3'});
  });

  it('tells the two OR options of a Q8 part apart', () => {
    expect(questionLabel('Q8A', 0, 2)).toEqual({number: '8A', option: 1, short: '8A-1'});
    expect(questionLabel('Q8A', 1, 2)).toEqual({number: '8A', option: 2, short: '8A-2'});
    expect(questionLabel('Q8B', 0, 1)).toEqual({number: '8B', option: null, short: '8B'});
  });
});

describe('the clock', () => {
  it('announces ten, five and one minute left as the clock passes them', () => {
    expect(crossedMark(601, 600)).toBe(600);
    expect(crossedMark(301, 299)).toBe(300);
    expect(crossedMark(61, 60)).toBe(60);
    expect(crossedMark(500, 499)).toBeNull();
  });

  it('announces nothing at load, or when the clock moves back', () => {
    expect(crossedMark(null, 250)).toBeNull();
    expect(crossedMark(250, 900)).toBeNull();
  });

  it('names the later mark when it jumps past two', () => {
    expect(crossedMark(700, 200)).toBe(300);
  });

  it('retries a failed submit with a growing wait, capped at 30 s', () => {
    expect(submitRetryDelay(1)).toBe(2_000);
    expect(submitRetryDelay(2)).toBe(4_000);
    expect(submitRetryDelay(4)).toBe(16_000);
    expect(submitRetryDelay(10)).toBe(30_000);
  });

  it('counts down by the server’s clock, not the browser’s', () => {
    const deadline = '2026-12-19T10:00:00.000Z';
    const serverNow = Date.parse('2026-12-19T09:59:00.000Z');
    // This browser runs 40 minutes fast.
    const offset = 40 * 60_000;
    expect(secondsLeftOn(deadline, offset, serverNow + offset)).toBe(60);
    expect(secondsLeftOn(null, offset, serverNow)).toBeNull();
    expect(secondsLeftOn(deadline, 0, serverNow + 120_000)).toBe(0);
  });

  it('says how long an open paper has left, and nothing before Start', () => {
    const now = new Date('2026-12-19T09:00:00.000Z');
    expect(secondsLeft(new Date('2026-12-19T10:12:00.000Z'), now)).toBe(72 * 60);
    expect(secondsLeft(null, now)).toBeNull();
  });
});

describe('the current-question ring', () => {
  it('adds a white inner ring and an accent outer ring', () => {
    const ring = paletteShadow('marked', true)!;
    expect(ring).toContain('inset 0 0 0 2px #FFFFFF');
    expect(ring).toMatch(/0 0 0 3px #1B1B1B$/);
  });

  it('keeps the green "answered and marked" ring inside it', () => {
    expect(paletteShadow('answeredMarked', true)).toContain(EXAM_PALETTE.answeredMarkedRing);
    expect(paletteShadow('answeredMarked', false)).toContain(EXAM_PALETTE.answeredMarkedRing);
    expect(paletteShadow('answered', false)).toBeUndefined();
  });
});

describe('resuming a custom mock', () => {
  it('matches the same chapters and sections in any order', () => {
    const open = customSelectionOf({custom: {chapterCodes: ['SCI-3', 'SCI-1'], sections: null, mix: null}})!;
    expect(sameSelection(open, {chapterCodes: ['SCI-1', 'SCI-3'], sections: null, mix: null})).toBe(true);
    expect(sameSelection(open, {chapterCodes: ['SCI-1'], sections: null, mix: null})).toBe(false);
    expect(sameSelection(open, {chapterCodes: ['SCI-1', 'SCI-3'], sections: ['Q1'], mix: null})).toBe(false);
  });

  it('knows nothing about a paper built before selections were kept', () => {
    expect(customSelectionOf({instantFeedback: false})).toBeNull();
    expect(customSelectionOf(null)).toBeNull();
  });
});

describe('the Mock test tab’s record', () => {
  const base = {
    id: 'a1',
    submittedAt: new Date('2026-12-18T10:00:00Z'),
    startedAt: new Date('2026-12-18T07:30:00Z'),
    paper: {kind: 'FULL_MOCK' as const, title: 'Mock test · XII Science', totalMarks: 80},
  };

  it('counts a paper still waiting on Q7/Q8 at what Q1–Q6 scored', () => {
    // A best score that only counted checked papers said "Not attempted yet"
    // to a student with forty-eight mocks waiting on their teacher.
    const row = toHistoryRow({...base, scoreTotal: null, scoreAuto: 47, manualPending: true});
    expect(row).toMatchObject({score: 47, pending: true, kind: 'FULL_MOCK'});
  });

  it('uses the total once a teacher has checked it', () => {
    const row = toHistoryRow({...base, scoreTotal: 62, scoreAuto: 47, manualPending: false});
    expect(row).toMatchObject({score: 62, pending: false});
  });
});

describe('the review page’s verdicts', () => {
  it('shows a checked Q7/Q8 as its mark, not "awaiting check" forever', () => {
    expect(reviewVerdict({manual: true, teacherMarked: true, result: null})).toBe('checked');
    expect(reviewVerdict({manual: true, teacherMarked: false, result: null})).toBe('pending');
  });

  it('draws an objective answer that is not released yet neutral, not wrong', () => {
    expect(reviewVerdict({manual: false, teacherMarked: false, result: null})).toBe('unreleased');
  });

  it('tells full, part and no marks apart', () => {
    const at = (isCorrect: boolean, marksAwarded: number) =>
      reviewVerdict({manual: false, teacherMarked: false, result: {isCorrect, marksAwarded}});
    expect(at(true, 2)).toBe('correct');
    expect(at(false, 1)).toBe('partial');
    expect(at(false, 0)).toBe('wrong');
    expect(isMiss({verdict: 'partial'})).toBe(true);
    expect(isMiss({verdict: 'unreleased'})).toBe(false);
  });
});

describe('the result’s practice link', () => {
  it('names the chapter Q1–Q6 went worst in', () => {
    expect(
      weakestOf([
        {code: 'SCI-1', name: 'Advanced Web Designing', marks: 15, possible: 20},
        {code: 'SCI-5', name: 'Server-Side Scripting', marks: 4, possible: 15},
        {code: 'SCI-3', name: 'Advanced JavaScript', marks: 10, possible: 10},
      ]),
    ).toEqual({code: 'SCI-5', name: 'Server-Side Scripting'});
  });

  it('has nothing to suggest after full marks', () => {
    expect(weakestOf([{code: 'SCI-1', name: 'A', marks: 5, possible: 5}])).toBeNull();
    expect(weakestOf([])).toBeNull();
  });
});

describe('whether a submitted paper waits for a teacher', () => {
  const items = [
    ...Array.from({length: 8}, (_, index) => ({
      section: 'Q7',
      position: index + 1,
      questionId: `q7-${index + 1}`,
    })),
    {section: 'Q8A', position: 1, questionId: 'q8a-1'},
    {section: 'Q8A', position: 2, questionId: 'q8a-2'},
    {section: 'Q1', position: 1, questionId: 'q1-1'},
  ];

  it('does not wait when every Q7/Q8 answer was left blank', () => {
    // The total used to stay "awaiting check" for ever: nothing in the paper
    // would ever be marked to release it.
    const responses = [
      {questionId: 'q1-1', answer: '<form>'},
      {questionId: 'q7-1', answer: '   '},
      {questionId: 'q8a-1', answer: null},
    ];
    expect(manualPendingAtSubmit(items, responses, 5, DEFAULT_SCORING_RULES)).toBe(false);
  });

  it('waits for a written Q7 answer or a written Q8 option', () => {
    expect(
      manualPendingAtSubmit(items, [{questionId: 'q7-3', answer: 'SEO'}], 5, DEFAULT_SCORING_RULES),
    ).toBe(true);
    expect(
      manualPendingAtSubmit(items, [{questionId: 'q8a-2', answer: '<p>'}], 5, DEFAULT_SCORING_RULES),
    ).toBe(true);
  });

  it('never waits on a paper with no Q7/Q8 at all', () => {
    expect(
      manualPendingAtSubmit(
        [{section: 'Q1', position: 1, questionId: 'q1-1'}],
        [{questionId: 'q1-1', answer: 'x'}],
        5,
        DEFAULT_SCORING_RULES,
      ),
    ).toBe(false);
  });
});
