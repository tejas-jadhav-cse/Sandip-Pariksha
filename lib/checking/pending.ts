import {AttemptStatus, type PaperKind, Prisma} from '@prisma/client';
import {fromPacked, readPacked} from '../attempts/packed';
import {itemsOfPapers} from '../attempts/paper-items';
import {type ManualResponse, type ScoringRules, manualTotal} from '../engine/score';
import {shortAttemptIn} from '../papers/built';
import {prisma} from '../prisma';
import {scoringRules} from '../scoring';

/**
 * What "waiting for a mark" means, once, for every screen that counts it
 * (D-58).
 *
 * The dashboard tile, its alert, the sidebar badge, the by-paper queue and
 * the by-question queue all show how many Q7/Q8 answers a teacher still has
 * to read. They used to disagree — 137 on the dashboard, 130 on the checking
 * page — because the by-paper count took every manual answer without a mark,
 * blank ones and a sixth Q7 answer included, while the by-question count
 * applied the board rules. Now both read the same rows through the same
 * `needsMark` set, and only the grouping differs.
 */

/** Q7 offers eight and counts five, unless the blueprint says otherwise. */
export const DEFAULT_SHORT_ATTEMPT = 5;

export interface QuestionFilters {
  streamId?: string;
  batchId?: string;
  kind?: PaperKind;
  /** Papers submitted on or after this day. */
  since?: Date;
}

/** One submitted manual answer: a SHORT or CODE response, row or packed. */
export interface ManualAnswerRow {
  attemptId: string;
  questionId: string;
  paperId: string;
  submittedAt: Date | null;
  checkedAt: Date | null;
}

export function answerKey(attemptId: string, questionId: string): string {
  return `${attemptId}:${questionId}`;
}

/**
 * Every Q7/Q8 answer on a submitted, non-preview paper, as rows.
 *
 * Packed attempts (v2 §7) are read too: they are finished, so nothing on them
 * is pending, but their marks still count as checked.
 */
export async function loadManualAnswers(filters: QuestionFilters = {}): Promise<ManualAnswerRow[]> {
  const attemptWhere = {
    status: AttemptStatus.SUBMITTED,
    isPreview: false,
    ...(filters.since ? {submittedAt: {gte: filters.since}} : {}),
    paper: {
      ...(filters.streamId ? {streamId: filters.streamId} : {}),
      ...(filters.kind ? {kind: filters.kind} : {}),
    },
    ...(filters.batchId ? {user: {student: {batches: {some: {batchId: filters.batchId}}}}} : {}),
  } satisfies Prisma.AttemptWhereInput;

  const responses = await prisma.response.findMany({
    where: {question: {type: {in: ['SHORT', 'CODE']}}, attempt: attemptWhere},
    select: {
      questionId: true,
      attemptId: true,
      checkedAt: true,
      attempt: {select: {paperId: true, submittedAt: true}},
    },
  });

  const rows: ManualAnswerRow[] = responses.map((response) => ({
    attemptId: response.attemptId,
    questionId: response.questionId,
    paperId: response.attempt.paperId,
    submittedAt: response.attempt.submittedAt,
    checkedAt: response.checkedAt,
  }));

  const packedAttempts = await prisma.attempt.findMany({
    where: {...attemptWhere, answers: {not: Prisma.DbNull}},
    select: {id: true, paperId: true, submittedAt: true, answers: true},
  });
  if (packedAttempts.length > 0) {
    const entries = packedAttempts.flatMap((attempt) =>
      (readPacked(attempt.answers) ?? []).map((entry) => ({attempt, entry})),
    );
    const manual = new Set(
      (
        await prisma.question.findMany({
          where: {
            id: {in: [...new Set(entries.map(({entry}) => entry.q))]},
            type: {in: ['SHORT', 'CODE']},
          },
          select: {id: true},
        })
      ).map((question) => question.id),
    );
    for (const {attempt, entry} of entries) {
      if (!manual.has(entry.q)) continue;
      rows.push({
        attemptId: attempt.id,
        questionId: entry.q,
        paperId: attempt.paperId,
        submittedAt: attempt.submittedAt,
        checkedAt: entry.at ? new Date(entry.at) : null,
      });
    }
  }

  return rows;
}

// ---------------------------------------------------------------------------
// Which answers still want a mark
// ---------------------------------------------------------------------------

/** One attempt's manual half, as `wantedAnswers` needs it. */
export interface AttemptManualHalf {
  attemptId: string;
  /** Q7's "attempt any five" for this paper's course. */
  shortAttempt: number;
  items: readonly {questionId: string; section: string; position: number}[];
  answers: ReadonlyMap<
    string,
    {answer: unknown; marksAwarded: number | null; checkedAt: Date | null}
  >;
}

/**
 * `answerKey`s of every answer that counts toward a total or still needs a
 * mark (`manualTotal`'s `counted` ∪ `needsMark`).
 *
 * An unchecked answer in this set is one somebody has to read. An answer
 * outside it — a sixth Q7 answer under the board rule, the weaker of two
 * marked Q8 options — does not count however it is marked.
 */
export function wantedAnswers(
  attempts: readonly AttemptManualHalf[],
  rules: ScoringRules,
): Set<string> {
  const out = new Set<string>();

  for (const attempt of attempts) {
    const manualItems = attempt.items.filter(
      (item) => item.section === 'Q7' || item.section.startsWith('Q8'),
    );
    if (manualItems.length === 0) continue;

    const manual: ManualResponse[] = manualItems.map((item) => {
      const response = attempt.answers.get(item.questionId);
      const answer = response?.answer;
      return {
        questionId: item.questionId,
        section: item.section,
        position: item.position,
        attempted: typeof answer === 'string' && answer.trim().length > 0,
        checked: response?.checkedAt != null,
        marksAwarded: response?.marksAwarded ?? null,
      };
    });

    const total = manualTotal(manual, attempt.shortAttempt, rules);
    for (const id of [...total.needsMark, ...total.counted]) {
      out.add(answerKey(attempt.attemptId, id));
    }
  }

  return out;
}

/**
 * `wantedAnswers` for these attempts, loaded in a fixed number of queries.
 *
 * Batched on purpose. The obvious shape — load one attempt's manual
 * responses, work out its total, repeat — is two queries per attempt, and
 * this list is every pending paper in the college. At ninety attempts that
 * was 295 ms and the only thing on these screens over 40; at a real intake
 * it is thousands of round trips.
 */
export async function needsMarkFor(attemptIds: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(attemptIds)];
  if (ids.length === 0) return new Set();

  const rules = await scoringRules();

  const attempts = await prisma.attempt.findMany({
    where: {id: {in: ids}},
    select: {id: true, paperId: true, answers: true, paper: {select: {streamId: true, settings: true}}},
  });
  if (attempts.length === 0) return new Set();

  const rows = await prisma.response.findMany({
    where: {attemptId: {in: ids}},
    select: {attemptId: true, questionId: true, answer: true, marksAwarded: true, checkedAt: true},
  });

  const byAttempt = new Map<
    string,
    Map<string, {answer: unknown; marksAwarded: number | null; checkedAt: Date | null}>
  >();
  const put = (
    attemptId: string,
    questionId: string,
    value: {answer: unknown; marksAwarded: number | null; checkedAt: Date | null},
  ) => {
    const map = byAttempt.get(attemptId) ?? new Map();
    map.set(questionId, value);
    byAttempt.set(attemptId, map);
  };
  for (const row of rows) put(row.attemptId, row.questionId, row);
  // And the packed ones (v2 §7).
  for (const attempt of attempts) {
    for (const entry of readPacked(attempt.answers) ?? []) {
      const row = fromPacked(attempt.id, entry);
      put(attempt.id, row.questionId, row);
    }
  }

  // Packed (generated papers, D-117) or rows.
  const itemsByPaper = await itemsOfPapers(attempts.map((attempt) => attempt.paperId));

  // How many of Q7's eight count, per course rather than per paper: the
  // blueprint belongs to the course's subject, so papers of one course share
  // the answer.
  const streamIds = [...new Set(attempts.map((attempt) => attempt.paper.streamId))];
  const blueprints = await prisma.blueprint.findMany({
    where: {subject: {courseId: {in: streamIds}}, version: {status: 'ACTIVE'}},
    select: {data: true, subject: {select: {courseId: true}}},
  });
  const shortByStream = new Map<string, number>();
  for (const blueprint of blueprints) {
    const sections = (blueprint.data as {sections?: {code: string; attempt?: number}[]} | null)
      ?.sections;
    const short = sections?.find((section) => section.code === 'Q7');
    shortByStream.set(blueprint.subject.courseId, short?.attempt ?? DEFAULT_SHORT_ATTEMPT);
  }

  return wantedAnswers(
    attempts.map((attempt) => ({
      attemptId: attempt.id,
      // A paper generated to a teacher's own pattern says how many it counts.
      shortAttempt: shortAttemptIn(
        attempt.paper.settings,
        shortByStream.get(attempt.paper.streamId) ?? DEFAULT_SHORT_ATTEMPT,
      ),
      items: itemsByPaper.get(attempt.paperId) ?? [],
      answers: byAttempt.get(attempt.id) ?? new Map(),
    })),
    rules,
  );
}

// ---------------------------------------------------------------------------
// Counting — the same rows, two groupings
// ---------------------------------------------------------------------------

export interface PaperTally {
  paperId: string;
  /** Answers somebody still has to read (unchecked and wanted). */
  pending: number;
  /** Answers with a mark. */
  checked: number;
  /** Attempts with at least one answer pending. */
  students: number;
  /** The latest submission among those attempts. */
  lastSubmittedAt: Date | null;
}

/** The by-paper queue's numbers (spec §12.3). Papers with nothing pending are left out. */
export function tallyByPaper(
  rows: readonly ManualAnswerRow[],
  wanted: ReadonlySet<string>,
): PaperTally[] {
  const byPaper = new Map<string, PaperTally & {attempts: Set<string>}>();

  for (const row of rows) {
    const entry = byPaper.get(row.paperId) ?? {
      paperId: row.paperId,
      pending: 0,
      checked: 0,
      students: 0,
      lastSubmittedAt: null,
      attempts: new Set<string>(),
    };

    if (row.checkedAt) {
      entry.checked += 1;
    } else if (wanted.has(answerKey(row.attemptId, row.questionId))) {
      entry.pending += 1;
      entry.attempts.add(row.attemptId);
      if (row.submittedAt && (!entry.lastSubmittedAt || row.submittedAt > entry.lastSubmittedAt)) {
        entry.lastSubmittedAt = row.submittedAt;
      }
    }

    byPaper.set(row.paperId, entry);
  }

  return [...byPaper.values()]
    .filter((entry) => entry.pending > 0)
    .map(({attempts, ...entry}) => ({...entry, students: attempts.size}))
    .sort((a, b) => (b.lastSubmittedAt?.getTime() ?? 0) - (a.lastSubmittedAt?.getTime() ?? 0));
}

export interface QuestionTally {
  questionId: string;
  pending: number;
  checked: number;
  /** Different papers it turned up in. */
  papers: number;
  /** Latest submission of any paper it is on, in ms. */
  latest: number;
}

/** The by-question queue's numbers (D-61). */
export function tallyByQuestion(
  rows: readonly ManualAnswerRow[],
  wanted: ReadonlySet<string>,
): QuestionTally[] {
  const byQuestion = new Map<string, QuestionTally & {paperIds: Set<string>}>();

  for (const row of rows) {
    const entry = byQuestion.get(row.questionId) ?? {
      questionId: row.questionId,
      pending: 0,
      checked: 0,
      papers: 0,
      latest: 0,
      paperIds: new Set<string>(),
    };
    entry.paperIds.add(row.paperId);
    entry.latest = Math.max(entry.latest, row.submittedAt?.getTime() ?? 0);

    if (row.checkedAt) entry.checked += 1;
    else if (wanted.has(answerKey(row.attemptId, row.questionId))) entry.pending += 1;

    byQuestion.set(row.questionId, entry);
  }

  return [...byQuestion.values()].map(({paperIds, ...entry}) => ({
    ...entry,
    papers: paperIds.size,
  }));
}

// ---------------------------------------------------------------------------
// Walking the answers to one question
// ---------------------------------------------------------------------------

export interface PickCandidate {
  checked: boolean;
  /** In `wantedAnswers`: counts, or still needs a mark. */
  wanted: boolean;
}

/**
 * The order in which to offer the answers to one question (spec §12.3).
 *
 * Forward — opening the question, Save-and-next and Skip — starts just after
 * `after` and wraps, so a skipped answer comes back once everything else has
 * been offered. Only answers somebody must still read, unless reviewing.
 *
 * Backward — Previous — walks towards the start without wrapping, and offers
 * answers that already have a mark: going back is how a teacher corrects the
 * one they just saved.
 *
 * Returns indexes into `list`; the caller skips the ones another teacher has
 * locked.
 */
export function pickOrder(
  list: readonly PickCandidate[],
  options: {after?: number; before?: number; reviewing?: boolean},
): number[] {
  const reviewing = options.reviewing === true;
  const out: number[] = [];

  if (options.before !== undefined && options.before >= 0) {
    for (let index = Math.min(options.before, list.length) - 1; index >= 0; index -= 1) {
      const entry = list[index]!;
      if (entry.wanted || reviewing) out.push(index);
    }
    return out;
  }

  const start = options.after !== undefined && options.after >= 0 ? options.after + 1 : 0;
  for (let step = 0; step < list.length; step += 1) {
    const index = (start + step) % list.length;
    const entry = list[index]!;
    if (entry.checked && !reviewing) continue;
    if (!entry.wanted && !reviewing) continue;
    out.push(index);
  }
  return out;
}
