/**
 * Scoring and answer normalisation (spec §9).
 *
 * Pure: no database, no settings lookup, no clock. Everything that can be
 * argued about — whether a wrong option in Q4 costs the whole question,
 * whether Q7 counts the first five attempted or the best five — arrives as a
 * `ScoringRules` object so the super admin can change it without a release
 * (spec §9.2) and so every rule can be unit-tested both ways.
 *
 * The board's own answer-writing instructions (spec §2.2) are what
 * `normalise` implements. They are deliberately strict: "HTML" is not an
 * accepted spelling of "Hyper Text Markup Language" unless a teacher put it in
 * `acceptedAnswers`, and "six" is not 6. Marking generously here would teach a
 * student a habit the board will fail them for in February.
 */
import type {QuestionTypeCode} from '../questions/definition';

export interface ScoringRules {
  /** A wrong option anywhere in Q4/Q5 scores the question zero (spec §9.2). */
  mcqWrongOptionZeroes: boolean;
  /** One mark per correct option chosen, rather than all-or-nothing. */
  mcqPartialCredit: boolean;
  /**
   * Which Q7 answers count when a student attempts more than the paper asks
   * for. The board's instruction is "attempt any five"; `FIRST_ATTEMPTED`
   * reads that as the first five in section order, which is what spec §9.2
   * says and what a human checker does with a paper book.
   */
  q7Counted: 'FIRST_ATTEMPTED' | 'BEST';
  /** Strip a trailing full stop, except when the answer is a file extension. */
  ignoreTrailingPunctuation: boolean;
}

export const DEFAULT_SCORING_RULES: ScoringRules = {
  mcqWrongOptionZeroes: true,
  mcqPartialCredit: true,
  q7Counted: 'FIRST_ATTEMPTED',
  ignoreTrailingPunctuation: true,
};

/** An answer as it is stored on `Response.answer`, already mapped to canonical. */
export type AnswerValue = string | boolean | number | number[] | null;

export interface ScorableQuestion {
  type: QuestionTypeCode;
  /** FIB: the answer. TF: boolean. MCQ: index or indexes. MATCH: right item. */
  answerKey: unknown;
  acceptedAnswers: readonly string[];
  marks: number;
}

export interface Score {
  marksAwarded: number;
  isCorrect: boolean;
}

/** A file extension, which keeps its leading dot and has no trailing one. */
const EXTENSION = /^\.[a-z0-9]+$/;

/**
 * The board's answer rules, as a comparison (spec §2.2, §9.1).
 *
 * - case does not matter (rule 6)
 * - `alt + p` and `alt+p` are the same answer (rule 7)
 * - `< form >`, `<form >` and `<form>` are the same tag (rule 2)
 * - runs of whitespace collapse, and the ends are trimmed
 *
 * What it deliberately does NOT do: expand abbreviations (rule 1), turn words
 * into digits (rule 3) or words into symbols (rule 4), or add the dot to an
 * extension (rule 5). Those are the answer's own content, and a student who
 * writes "six" has not followed the instruction. A teacher who disagrees adds
 * the spelling to `acceptedAnswers`, which is a decision with a name on it.
 */
export function normalise(input: string, rules: Partial<ScoringRules> = {}): string {
  const ignoreTrailing = rules.ignoreTrailingPunctuation ?? true;

  const base = input
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    // "alt + p" -> "alt+p"
    .replace(/\s*\+\s*/g, '+')
    // "< form >" -> "<form>", "a / b" -> "a/b", "x = 1" -> "x=1"
    .replace(/\s*([<>/=])\s*/g, '$1');

  if (!ignoreTrailing || EXTENSION.test(base)) return base;
  // ".jpg" keeps its dot above; "a full sentence." loses the one at the end.
  return base.replace(/\.+$/, '');
}

/** Every spelling a FIB answer accepts: the key plus whatever faculty added. */
export function acceptedSpellings(question: ScorableQuestion): string[] {
  const key = typeof question.answerKey === 'string' ? [question.answerKey] : [];
  return [...key, ...question.acceptedAnswers];
}

function asIndexes(value: unknown): number[] {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is number => Number.isInteger(entry));
  }
  return [];
}

/** True when a student has put something in the box; "" and null have not. */
export function isAttempted(answer: AnswerValue): boolean {
  if (answer === null || answer === undefined) return false;
  if (typeof answer === 'string') return answer.trim().length > 0;
  if (Array.isArray(answer)) return answer.length > 0;
  return true;
}

function fibScore(question: ScorableQuestion, answer: AnswerValue, rules: ScoringRules): Score {
  if (typeof answer !== 'string' || answer.trim() === '') {
    return {marksAwarded: 0, isCorrect: false};
  }
  const given = normalise(answer, rules);
  const hit = acceptedSpellings(question).some((spelling) => normalise(spelling, rules) === given);
  return {marksAwarded: hit ? question.marks : 0, isCorrect: hit};
}

function trueFalseScore(question: ScorableQuestion, answer: AnswerValue): Score {
  const given =
    typeof answer === 'boolean'
      ? answer
      : typeof answer === 'string'
        ? answer.trim().toLowerCase() === 'true'
        : null;
  const hit = given !== null && given === question.answerKey;
  return {marksAwarded: hit ? question.marks : 0, isCorrect: hit};
}

function singleChoiceScore(question: ScorableQuestion, answer: AnswerValue): Score {
  const hit = typeof answer === 'number' && answer === question.answerKey;
  return {marksAwarded: hit ? question.marks : 0, isCorrect: hit};
}

/**
 * Q4 and Q5 — two or three correct options out of five or six (spec §9.2).
 *
 * Defaults: more selections than the question allows scores zero, any wrong
 * option scores zero, and what is left earns a mark per correct option. Full
 * marks only when every correct option is there, so `isCorrect` is not the
 * same thing as "scored something".
 */
export function multiChoiceScore(
  question: ScorableQuestion,
  answer: AnswerValue,
  rules: ScoringRules,
): Score {
  const correct = asIndexes(question.answerKey);
  const selected = [...new Set(asIndexes(answer))];
  const perOption = correct.length > 0 ? question.marks / correct.length : 0;

  if (selected.length === 0) return {marksAwarded: 0, isCorrect: false};

  // The screen stops a student selecting a third option in Q4; an answer that
  // arrives with one anyway came from somewhere other than the screen.
  if (selected.length > correct.length) return {marksAwarded: 0, isCorrect: false};

  const right = selected.filter((index) => correct.includes(index));
  const wrong = selected.length - right.length;
  const allRight = right.length === correct.length && wrong === 0;

  if (wrong > 0 && rules.mcqWrongOptionZeroes) return {marksAwarded: 0, isCorrect: false};
  if (!rules.mcqPartialCredit) {
    return {marksAwarded: allRight ? question.marks : 0, isCorrect: allRight};
  }

  return {marksAwarded: right.length * perOption, isCorrect: allRight};
}

/**
 * One Q6 pair. The stored answer is the right item's text, not its position:
 * the right column is shuffled per attempt (spec §8.2) and a position would
 * stop meaning anything the moment the seed changed.
 */
function matchScore(question: ScorableQuestion, answer: AnswerValue, rules: ScoringRules): Score {
  if (typeof answer !== 'string' || typeof question.answerKey !== 'string') {
    return {marksAwarded: 0, isCorrect: false};
  }
  const hit = normalise(answer, rules) === normalise(question.answerKey, rules);
  return {marksAwarded: hit ? question.marks : 0, isCorrect: hit};
}

/**
 * Scores one answer, or returns `null` for the two sections a person marks.
 *
 * `null` is not "zero": Q7 and Q8 go to the checking queue and the attempt
 * stays `manualPending` until a teacher has been through them (spec §9.3).
 */
export function scoreAuto(
  question: ScorableQuestion,
  answer: AnswerValue,
  rules: ScoringRules = DEFAULT_SCORING_RULES,
): Score | null {
  switch (question.type) {
    case 'FIB':
      return fibScore(question, answer, rules);
    case 'TF':
      return trueFalseScore(question, answer);
    case 'MCQ1':
      return singleChoiceScore(question, answer);
    case 'MCQ2':
    case 'MCQ3':
      return multiChoiceScore(question, answer, rules);
    case 'MATCH':
      return matchScore(question, answer, rules);
    case 'SHORT':
    case 'CODE':
      return null;
  }
}

/** Whether a type is marked by the machine or by a teacher (spec §1). */
export function isAutoChecked(type: QuestionTypeCode): boolean {
  return type !== 'SHORT' && type !== 'CODE';
}

// ---------------------------------------------------------------------------
// Which answers count
// ---------------------------------------------------------------------------

export interface CountableResponse {
  questionId: string;
  /** Position in the section, from the paper. Section order, not click order. */
  position: number;
  attempted: boolean;
  /** Marks a teacher gave, where they have. */
  marksAwarded: number | null;
}

/**
 * Q7 offers eight and counts five (spec §2.1, §9.2).
 *
 * Returns the question ids that count. Everything else a student wrote is kept
 * and shown as "not counted" rather than deleted — they wrote it, and a
 * checker who disagrees with the cut-off needs to see it.
 */
export function countedShortAnswers(
  responses: readonly CountableResponse[],
  attempt: number,
  rules: ScoringRules = DEFAULT_SCORING_RULES,
): string[] {
  const attempted = responses
    .filter((response) => response.attempted)
    .sort((a, b) => a.position - b.position);

  if (attempted.length <= attempt) return attempted.map((response) => response.questionId);

  if (rules.q7Counted === 'BEST') {
    return [...attempted]
      .sort((a, b) => (b.marksAwarded ?? 0) - (a.marksAwarded ?? 0) || a.position - b.position)
      .slice(0, attempt)
      .map((response) => response.questionId);
  }

  return attempted.slice(0, attempt).map((response) => response.questionId);
}

/**
 * Q8 offers two and counts one, per part (spec §9.2).
 *
 * A student who answered both options gets the better mark. Not the first, and
 * not an average: the board's "or" means the attempt they want marked, and a
 * student who tried the second because the first went wrong should not be
 * punished for leaving the first on the page.
 */
export function countedCodeAnswer(responses: readonly CountableResponse[]): string | null {
  const attempted = responses.filter((response) => response.attempted);
  if (attempted.length === 0) return null;

  return [...attempted].sort(
    (a, b) => (b.marksAwarded ?? 0) - (a.marksAwarded ?? 0) || a.position - b.position,
  )[0]!.questionId;
}

/** No negative marking anywhere (spec §9.2). Kept as a named fact, not a stray 0. */
export const PENALTY_FOR_A_WRONG_ANSWER = 0;

// ---------------------------------------------------------------------------
// The manual half of a paper
// ---------------------------------------------------------------------------

/** One manual answer, as the checking screen and the total both see it. */
export interface ManualResponse extends CountableResponse {
  /** Q7, Q8A or Q8B. */
  section: string;
  /** Null until a teacher has marked it. */
  checked: boolean;
}

export interface ManualTotal {
  /** The marks that count toward the paper (spec §9.2). */
  marks: number;
  /** Question ids whose marks count. */
  counted: string[];
  /**
   * Attempted answers that do not count — Q7's sixth onward, and the weaker
   * of two Q8 options. Shown to the student and the checker as "not counted"
   * rather than hidden: they wrote it, and a checker who disagrees with the
   * cut-off needs to see what was cut.
   */
  notCounted: string[];
  /** True while any answer that could count is still unmarked. */
  pending: boolean;
  /**
   * The answers somebody still has to read.
   *
   * NOT the same as the unmarked members of `counted`. When a student
   * attempted both Q8 options and only one has a mark, "the better of the
   * two" picks the marked one by default — so the unmarked sibling looks
   * like it does not count, when in fact nothing is decided until it has a
   * mark too. Asking `counted` what to mark next skips it forever.
   */
  needsMark: string[];
}

/**
 * Totals the part of a paper a person marks (spec §9.2, §9.3).
 *
 * Two board rules decide what counts, and both are about offering more than
 * the student has to do: Q7 shows eight and counts five, Q8 offers two
 * options in each part and counts one. Neither can be applied question by
 * question — "does this Q7 answer count?" depends on the other seven — which
 * is why the total is computed over the whole paper every time a mark is
 * saved rather than accumulated.
 *
 * `shownPerShortSection` is the blueprint's `attempt` for Q7 (five on a board
 * paper). A paper without that section simply has no Q7 responses.
 */
export function manualTotal(
  responses: readonly ManualResponse[],
  shortAttempt: number,
  rules: ScoringRules = DEFAULT_SCORING_RULES,
): ManualTotal {
  const counted = new Set<string>();

  const short = responses.filter((response) => response.section === 'Q7');
  for (const id of countedShortAnswers(short, shortAttempt, rules)) counted.add(id);

  // Each Q8 part is its own OR choice, so each is counted on its own.
  for (const section of ['Q8A', 'Q8B']) {
    const part = responses.filter((response) => response.section === section);
    const best = countedCodeAnswer(part);
    if (best) counted.add(best);
  }

  const byId = new Map(responses.map((response) => [response.questionId, response]));
  const marks = [...counted].reduce((total, id) => total + (byId.get(id)?.marksAwarded ?? 0), 0);

  const notCounted = responses
    .filter((response) => response.attempted && !counted.has(response.questionId))
    .map((response) => response.questionId);

  const needsMark = responses
    .filter((response) => stillDecides(response, counted, rules))
    .map((response) => response.questionId);

  return {
    marks,
    counted: [...counted],
    notCounted,
    pending: needsMark.length > 0,
    needsMark,
  };
}

/**
 * Does this answer still hold the paper open?
 *
 * An unmarked answer that counts, obviously. But also an unmarked one that
 * does NOT currently count and could come to: both Q8 options attempted with
 * one unmarked leaves "the higher of the two" undecided, and the same is true
 * of every attempted Q7 answer when the rule is `BEST`.
 *
 * Under the default `FIRST_ATTEMPTED` a sixth Q7 answer can never count
 * however it is marked, so nobody has to read it and the student is not kept
 * waiting while nobody does.
 */
function stillDecides(
  response: ManualResponse,
  counted: ReadonlySet<string>,
  rules: ScoringRules,
): boolean {
  if (response.checked) return false;
  if (counted.has(response.questionId)) return true;
  if (!response.attempted) return false;

  if (response.section === 'Q7') return rules.q7Counted === 'BEST';
  // Q8 always picks by marks, so an unmarked attempt is always undecided.
  return true;
}
