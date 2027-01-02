import {SCIENCE_BLUEPRINT} from '../../prisma/seed/blueprints';
import {DIFFICULTIES} from '../../lib/engine/difficulty';
import {fullPaperCells} from '../../lib/engine/paper';
import {mulberry32} from '../../lib/engine/random';
import {DEFAULT_SCORING_RULES, isAutoChecked, manualTotal} from '../../lib/engine/score';
import {buildExamReport} from '../../lib/live/exam-report';
import type {LiveExamPapers, LiveReport} from '../../lib/live/report';

/**
 * A whole invented live exam, marked and finished, for the report's tests and
 * for looking at the PDF: the board's Science paper sat by `size` students of
 * differing ability, the same every time.
 */
export function sampleExam(size: number, options: {absent?: number} = {}) {
  const rng = mulberry32(11);
  const names = ['Advanced Web Designing', 'Introduction to SEO', 'Advanced JavaScript'].concat([
    'Emerging Technologies',
    'Server-Side Scripting (PHP)',
    'E-Commerce and E-Governance',
  ]);
  const position = new Map<string, number>();
  const made = fullPaperCells(SCIENCE_BLUEPRINT).flatMap((cell) =>
    Array.from({length: cell.need}, () => {
      const at = (position.get(cell.section.code) ?? 0) + 1;
      position.set(cell.section.code, at);
      const number = Number(cell.chapterCode.split('-')[1]);
      const id = `${cell.section.code}-${at}`;
      return {
        item: {questionId: id, section: cell.section.code, position: at, orGroup: null},
        question: {
          id,
          type: cell.section.type,
          body: `Question ${id}: which of these describes the idea taught in chapter ${number}?`,
          marks: cell.section.code === 'Q6' ? 1 : cell.section.marksEach,
          options: ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'],
          answerKey:
            cell.section.type === 'MCQ1' ? 0 : cell.section.type === 'TF' ? true : 'correct',
          acceptedAnswers: [] as string[],
          difficulty: DIFFICULTIES[at % 3]!,
          concept: {
            topic: {chapter: {code: cell.chapterCode, number, name: names[number - 1]!}},
          },
        },
      };
    }),
  );
  const questions = made.map((entry) => entry.question);
  const items = made.map((entry) => entry.item);
  const when = new Date('2027-01-15T05:00:00.000Z');
  const people = ['Aarav Patil', 'Isha Kulkarni', 'Rohan Deshmukh', 'Sneha Jadhav', 'Omkar Shinde'];

  const attempts = Array.from({length: size}, (_, index) => {
    const ability = 0.2 + 0.75 * rng();
    const answers = questions.map((question) => {
      const auto = isAutoChecked(question.type);
      const tried = rng() < 0.93;
      const hard =
        question.difficulty === 'HARD' ? 0.25 : question.difficulty === 'EASY' ? -0.1 : 0;
      const right = tried && rng() < ability - hard;
      const marks = auto
        ? right
          ? question.marks
          : 0
        : tried
          ? Math.round(ability * question.marks * 2) / 2
          : 0;
      return {
        questionId: question.id,
        answer: tried
          ? question.type === 'MCQ1'
            ? right
              ? 0
              : 1 + Math.floor(rng() * 3)
            : question.type === 'TF'
              ? right
              : right
                ? 'correct'
                : 'something else'
          : null,
        isCorrect: auto ? right : null,
        marksAwarded: marks,
        checkedAt: auto || !tried ? null : when,
      };
    });
    const byId = new Map(answers.map((answer) => [answer.questionId, answer]));
    const scoreAuto = questions
      .filter((question) => isAutoChecked(question.type))
      .reduce((sum, question) => sum + byId.get(question.id)!.marksAwarded, 0);
    const manual = manualTotal(
      items
        .filter((item) => item.section === 'Q7' || item.section.startsWith('Q8'))
        .map((item) => ({
          ...item,
          attempted: byId.get(item.questionId)!.answer !== null,
          marksAwarded: byId.get(item.questionId)!.marksAwarded,
          checked: true,
        })),
      5,
      DEFAULT_SCORING_RULES,
    ).marks;
    return {
      attemptId: `a${index}`,
      userId: `u${index}`,
      scoreAuto,
      scoreTotal: scoreAuto + manual,
      manualPending: false,
      answers,
    };
  });

  const student = (index: number) => ({
    userId: `u${index}`,
    name: `${people[index % people.length]} ${index + 1}`,
    prn: `2026SUJC${String(1000 + index)}`,
    division: index % 2 ? 'B' : 'A',
  });
  const live: LiveReport = {
    title: 'First Term Examination: Information Technology',
    code: 'kcb-mtrq-snd',
    paperTitle: 'Live exam paper',
    totalMarks: 80,
    startedAt: when,
    endedAt: new Date(when.getTime() + 150 * 60_000),
    results: attempts.map((attempt, index) => ({
      ...student(index),
      status: 'SUBMITTED',
      scoreAuto: attempt.scoreAuto,
      scoreTotal: attempt.scoreTotal,
      manualPending: false,
      submittedAt: when,
      submitReason: index % 9 === 4 ? 'WARNING_LIMIT' : 'USER',
      warnings: index % 9 === 4 ? 3 : 0,
      minutesUsed: 90 + (index % 60),
    })),
    absentees: Array.from({length: options.absent ?? 0}, (_, index) => student(size + index)),
    flags: attempts.flatMap((_attempt, index) =>
      index % 9 === 4
        ? Array.from({length: 3}, () => ({
            name: student(index).name,
            prn: student(index).prn,
            type: 'TAB_SWITCH',
            at: when,
            countsAsWarning: true,
            durationMs: 2000,
          }))
        : [],
    ),
  };

  return buildExamReport({
    exam: {
      courseName: 'XII Science',
      subject: 'Information Technology',
      batches: ['12 Sci A', '12 Sci B'],
      teacher: 'Prof. Meera Deshmukh',
      durationMin: 150,
    },
    live,
    papers: {
      items,
      questions,
      attempts,
      rules: DEFAULT_SCORING_RULES,
      shortAttempt: 5,
    } as unknown as LiveExamPapers,
    blueprint: SCIENCE_BLUEPRINT.sections,
  });
}
