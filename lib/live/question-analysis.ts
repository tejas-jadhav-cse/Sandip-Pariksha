import {answerKey, wantedAnswers} from '../checking/pending';
import {SECTION_CODES} from '../engine/blueprint';
import {
  type AnswerValue,
  type ScoringRules,
  acceptedSpellings,
  isAttempted,
  isAutoChecked,
  normalise,
  scoreAuto,
} from '../engine/score';
import type {QuestionTypeCode} from '../questions/definition';

/**
 * The live exam's question analysis (spec §14.3: "exam report — score
 * distribution, % correct per question, most-chosen wrong option").
 *
 * Pure: the caller reads the paper, the bank questions and every submitted
 * attempt's answers — rows or packed (D-116), already flattened into
 * `AnalysisAnswer`s — and this works out the figures in memory. One exam is
 * at most 300 papers of ~60 questions, so a single pass over 18,000 answers is
 * cheaper than any query that tried to do it in SQL.
 *
 * Answers are compared in CANONICAL form. A student's option B is somebody
 * else's option D (spec §8.2), but `Response.answer` already holds the bank's
 * own index, so "option 2 was chosen 14 times" means the same option for all
 * fourteen of them.
 *
 * The figures:
 * - "% correct" is out of everybody who sat the paper. A question left blank
 *   is a question not got right, and a teacher asking "which ones did the
 *   class get wrong" means that; how many left it blank is its own column.
 * - Q4/Q5 count as correct only with full marks (as `isCorrect` does). Their
 *   partial marks show in the average.
 * - Q6 is one row per pair: each pair is its own bank item and its own mark
 *   (D-16), and "pair 3 went wrong" is the useful sentence.
 * - Q7/Q8 have no "correct": their average is over the answers a teacher has
 *   marked, alongside how many of the answers that need a mark have one. A
 *   sixth Q7 answer, which never counts, is not something to wait for — the
 *   same `wantedAnswers` the checking queue uses decides that (D-58).
 */

/** One paper item, in the order the paper holds it. */
export interface AnalysisItem {
  questionId: string;
  section: string;
  position: number;
  orGroup: number | null;
}

/** One bank question, with its key — faculty see it once the exam is over. */
export interface AnalysisQuestion {
  id: string;
  type: QuestionTypeCode;
  body: string;
  marks: number;
  options: unknown;
  answerKey: unknown;
  acceptedAnswers: readonly string[];
}

/** One stored answer, from a `Response` row or a packed entry alike. */
export interface AnalysisAnswer {
  questionId: string;
  /** Canonical, as stored. */
  answer: unknown;
  isCorrect: boolean | null;
  marksAwarded: number | null;
  checkedAt: Date | null;
}

/** One submitted paper. */
export interface AnalysisAttempt {
  attemptId: string;
  scoreAuto: number | null;
  scoreTotal: number | null;
  manualPending: boolean;
  answers: readonly AnalysisAnswer[];
}

/** An answer as a teacher reads it: text, or True/False for the UI to translate. */
export type ShownAnswer = {kind: 'text'; text: string} | {kind: 'bool'; value: boolean};

export interface AnswerCount {
  answer: ShownAnswer;
  count: number;
}

export interface QuestionStat {
  questionId: string;
  section: string;
  /** "Q3.4": section, then the item's place in it on the paper. */
  label: string;
  /** Index on the paper, Q1.1 first — the order to put rows back in. */
  order: number;
  type: QuestionTypeCode;
  marks: number;
  /** The question text; for a Q6 pair, its left item. */
  body: string;
  orGroup: number | null;
  /** Papers submitted. */
  sat: number;
  /** Papers with something in this answer box. */
  attempted: number;
  /** Q1–Q6: papers that got it fully right. Null for Q7/Q8. */
  correct: number | null;
  /** Q1–Q6: `correct` out of `sat`, 0–100. Null for Q7/Q8 or nobody sat. */
  percentCorrect: number | null;
  /**
   * Average marks. Q1–Q6: over everybody who sat. Q7/Q8: over the answers a
   * teacher has marked; null until one has been.
   */
  averageMarks: number | null;
  /** Q7/Q8: answers marked so far. Null for Q1–Q6. */
  checked: number | null;
  /** Q7/Q8: answers that count or still decide a total — marked or not. */
  toCheck: number | null;
  /** The right answer: options of an MCQ, the key of the rest. Empty for Q7/Q8. */
  correctAnswers: ShownAnswer[];
  /** The commonest wrong answers, most chosen first (up to three). */
  wrongAnswers: AnswerCount[];
}

export interface ScoreBand {
  /** Marks at the band's lower edge (included). */
  from: number;
  /** Marks at the band's upper edge (excluded, except the last band). */
  to: number;
  count: number;
}

export interface ScoreDistribution {
  /** What the scores are out of. */
  max: number;
  /** Papers counted. */
  scored: number;
  average: number | null;
  /** Ten bands, each a tenth of `max`. */
  bands: ScoreBand[];
}

export interface QuestionAnalysis {
  /** Papers submitted. */
  sat: number;
  questions: QuestionStat[];
  /** Q1–Q6, marked the moment a paper is handed in. */
  auto: ScoreDistribution;
  /** Totals of fully checked papers. Null when the paper has no Q7 or Q8. */
  total: ScoreDistribution | null;
}

/** How many of the commonest wrong answers to keep per question. */
export const WRONG_ANSWERS_KEPT = 3;
export const BAND_COUNT = 10;

const SECTION_RANK = new Map<string, number>(SECTION_CODES.map((code, index) => [code, index]));

/** Paper order: the board's section order, then position inside it. */
function inPaperOrder(items: readonly AnalysisItem[]): AnalysisItem[] {
  return [...items].sort(
    (a, b) =>
      (SECTION_RANK.get(a.section) ?? SECTION_CODES.length) -
        (SECTION_RANK.get(b.section) ?? SECTION_CODES.length) ||
      a.section.localeCompare(b.section) ||
      a.position - b.position,
  );
}

function optionTexts(question: AnalysisQuestion): string[] {
  return Array.isArray(question.options)
    ? question.options.map((option) => (typeof option === 'string' ? option : String(option)))
    : [];
}

function indexesOf(value: unknown): number[] {
  if (typeof value === 'number' && Number.isInteger(value)) return [value];
  if (Array.isArray(value)) {
    return [...new Set(value.filter((entry): entry is number => Number.isInteger(entry)))];
  }
  return [];
}

function asBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const word = value.trim().toLowerCase();
    if (word === 'true') return true;
    if (word === 'false') return false;
  }
  return null;
}

function correctAnswersOf(question: AnalysisQuestion): ShownAnswer[] {
  switch (question.type) {
    case 'FIB': {
      const key = acceptedSpellings(question)[0];
      return key === undefined ? [] : [{kind: 'text', text: key}];
    }
    case 'TF': {
      const key = asBoolean(question.answerKey);
      return key === null ? [] : [{kind: 'bool', value: key}];
    }
    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3': {
      const options = optionTexts(question);
      return indexesOf(question.answerKey)
        .sort((a, b) => a - b)
        .map((index) => ({kind: 'text', text: options[index] ?? `#${index + 1}`}));
    }
    case 'MATCH':
      return typeof question.answerKey === 'string'
        ? [{kind: 'text', text: question.answerKey}]
        : [];
    default:
      return [];
  }
}

/** A tally keyed by what the answer was; ties go to the earlier key. */
class Tally {
  private counts = new Map<string, {answer: ShownAnswer; count: number; first: number}>();

  add(key: string, answer: ShownAnswer): void {
    const entry = this.counts.get(key);
    if (entry) entry.count += 1;
    else this.counts.set(key, {answer, count: 1, first: this.counts.size});
  }

  top(limit: number): AnswerCount[] {
    return [...this.counts.values()]
      .sort((a, b) => b.count - a.count || a.first - b.first)
      .slice(0, limit)
      .map(({answer, count}) => ({answer, count}));
  }
}

/**
 * Wrong answers worth a teacher's attention. Only what a student actually
 * chose: a blank is counted in `attempted`, not here.
 */
function tallyWrong(
  question: AnalysisQuestion,
  answer: unknown,
  isCorrect: boolean,
  tally: Tally,
  rules: ScoringRules,
): void {
  switch (question.type) {
    case 'FIB': {
      if (isCorrect || typeof answer !== 'string') return;
      // The same comparison scoring uses, so "< Form >" and "<form>" are one
      // wrong answer, not two.
      const said = normalise(answer, rules);
      if (said) tally.add(said, {kind: 'text', text: said});
      return;
    }
    case 'TF': {
      const given = asBoolean(answer);
      const key = asBoolean(question.answerKey);
      if (given === null || given === key) return;
      tally.add(String(given), {kind: 'bool', value: given});
      return;
    }
    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3': {
      // Each wrong option a student ticked, in the bank's order: in Q4 a
      // student who ticked one right and one wrong option still chose the
      // wrong one, and that is the distractor doing its job.
      const options = optionTexts(question);
      const key = new Set(indexesOf(question.answerKey));
      const chosen = indexesOf(answer).sort((a, b) => a - b);
      for (const index of chosen) {
        if (key.has(index)) continue;
        tally.add(`#${index}`, {kind: 'text', text: options[index] ?? `#${index + 1}`});
      }
      return;
    }
    case 'MATCH': {
      // The right-column item chosen, which is stored as its text (D-16).
      if (isCorrect || typeof answer !== 'string' || answer.trim() === '') return;
      tally.add(answer, {kind: 'text', text: answer});
      return;
    }
    default:
      return;
  }
}

/** Ten bands of a tenth of `max` each; a score on an edge goes in the higher band. */
export function distribution(scores: readonly number[], max: number): ScoreDistribution {
  const counts = new Array<number>(BAND_COUNT).fill(0);
  for (const score of scores) {
    const fraction = max > 0 ? score / max : 0;
    const index = Math.min(BAND_COUNT - 1, Math.max(0, Math.floor(fraction * BAND_COUNT)));
    counts[index] = (counts[index] ?? 0) + 1;
  }
  const step = max / BAND_COUNT;
  return {
    max,
    scored: scores.length,
    average:
      scores.length > 0 ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
    bands: counts.map((count, index) => ({
      from: round(index * step),
      to: round((index + 1) * step),
      count,
    })),
  };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function analyseLiveExam(input: {
  items: readonly AnalysisItem[];
  questions: readonly AnalysisQuestion[];
  /** Submitted, non-preview papers of this exam. */
  attempts: readonly AnalysisAttempt[];
  /** What the paper is out of (80 on a board paper; the OR options are extra). */
  totalMarks: number;
  rules: ScoringRules;
  /** Q7's "attempt any five" for this paper. */
  shortAttempt: number;
}): QuestionAnalysis {
  const {attempts, rules} = input;
  const bank = new Map(input.questions.map((question) => [question.id, question]));
  const items = inPaperOrder(input.items).filter((item) => bank.has(item.questionId));

  const answersOf = attempts.map(
    (attempt) => new Map(attempt.answers.map((entry) => [entry.questionId, entry])),
  );

  // Which Q7/Q8 answers anybody needs to read: the checking queue's own rule.
  const wanted = wantedAnswers(
    attempts.map((attempt, index) => ({
      attemptId: attempt.attemptId,
      shortAttempt: input.shortAttempt,
      items,
      answers: answersOf[index]!,
    })),
    rules,
  );

  const inSection = new Map<string, number>();
  const questions: QuestionStat[] = items.map((item, order) => {
    const question = bank.get(item.questionId)!;
    const number = (inSection.get(item.section) ?? 0) + 1;
    inSection.set(item.section, number);

    const auto = isAutoChecked(question.type);
    const tally = new Tally();
    let attempted = 0;
    let correct = 0;
    let marks = 0;
    let checked = 0;
    let waiting = 0;

    attempts.forEach((attempt, index) => {
      const entry = answersOf[index]!.get(question.id);
      const answer = entry?.answer ?? null;
      const given = isAttempted(answer as AnswerValue);
      if (given) attempted += 1;

      if (!auto) {
        if (!given) return;
        if (entry?.checkedAt) {
          checked += 1;
          marks += entry.marksAwarded ?? 0;
        } else if (wanted.has(answerKey(attempt.attemptId, question.id))) {
          waiting += 1;
        }
        return;
      }

      // What the paper was marked at submit. An answer somehow left unmarked
      // is scored here by the same rule rather than counted as wrong.
      const score =
        entry && entry.isCorrect !== null
          ? {isCorrect: entry.isCorrect, marksAwarded: entry.marksAwarded ?? 0}
          : given
            ? (scoreAuto(question, answer as AnswerValue, rules) ?? {
                isCorrect: false,
                marksAwarded: 0,
              })
            : {isCorrect: false, marksAwarded: 0};

      if (score.isCorrect) correct += 1;
      marks += score.marksAwarded;
      if (given) tallyWrong(question, answer, score.isCorrect, tally, rules);
    });

    const sat = attempts.length;
    return {
      questionId: question.id,
      section: item.section,
      label: `${item.section}.${number}`,
      order,
      type: question.type,
      marks: question.marks,
      body: question.body,
      orGroup: item.orGroup,
      sat,
      attempted,
      correct: auto ? correct : null,
      percentCorrect: auto && sat > 0 ? (correct / sat) * 100 : null,
      averageMarks: auto ? (sat > 0 ? marks / sat : null) : checked > 0 ? marks / checked : null,
      checked: auto ? null : checked,
      toCheck: auto ? null : checked + waiting,
      correctAnswers: correctAnswersOf(question),
      wrongAnswers: auto ? tally.top(WRONG_ANSWERS_KEPT) : [],
    };
  });

  // Q1–Q6 are worth what their questions are worth on this paper.
  const autoMax = items.reduce((sum, item) => {
    const question = bank.get(item.questionId)!;
    return isAutoChecked(question.type) ? sum + question.marks : sum;
  }, 0);
  const hasManual = items.some((item) => !isAutoChecked(bank.get(item.questionId)!.type));

  return {
    sat: attempts.length,
    questions,
    auto: distribution(
      attempts.map((attempt) => attempt.scoreAuto ?? 0),
      autoMax,
    ),
    total: hasManual
      ? distribution(
          attempts
            .filter((attempt) => !attempt.manualPending && attempt.scoreTotal !== null)
            .map((attempt) => attempt.scoreTotal!),
          input.totalMarks,
        )
      : null,
  };
}

// ---------------------------------------------------------------------------
// The exports
// ---------------------------------------------------------------------------

/** An answer in the exports, which are English like the rest of the files. */
export function answerText(answer: ShownAnswer): string {
  return answer.kind === 'bool' ? (answer.value ? 'True' : 'False') : answer.text;
}

/** One question as a row of the workbook and the PDF (spec §14.4). */
export interface AnalysisExportRow {
  question: string;
  type: QuestionTypeCode;
  orGroup: number | null;
  marks: number;
  text: string;
  sat: number;
  attempted: number;
  /** Blank cells, not zeroes, where a figure does not apply (Q7/Q8). */
  correct: number | null;
  /** Rounded to a whole percent. */
  percentCorrect: number | null;
  /** Rounded to two decimals. */
  averageMarks: number | null;
  /** Q7/Q8: "12 of 30". */
  checked: string | null;
  correctAnswer: string;
  wrongAnswer: string | null;
  wrongCount: number | null;
  /** The next commonest wrong answers: "grey (2); blue (1)". */
  otherWrong: string | null;
}

export function analysisExportRows(analysis: QuestionAnalysis): AnalysisExportRow[] {
  return analysis.questions.map((row) => {
    const [top, ...rest] = row.wrongAnswers;
    return {
      question: row.label,
      type: row.type,
      orGroup: row.orGroup,
      marks: row.marks,
      text: row.body,
      sat: row.sat,
      attempted: row.attempted,
      correct: row.correct,
      percentCorrect: row.percentCorrect === null ? null : Math.round(row.percentCorrect),
      averageMarks: row.averageMarks === null ? null : round(row.averageMarks),
      checked: row.checked === null ? null : `${row.checked} of ${row.toCheck ?? 0}`,
      correctAnswer: row.correctAnswers.map(answerText).join('; '),
      wrongAnswer: top ? answerText(top.answer) : null,
      wrongCount: top ? top.count : null,
      otherWrong:
        rest.length > 0
          ? rest.map((wrong) => `${answerText(wrong.answer)} (${wrong.count})`).join('; ')
          : null,
    };
  });
}
