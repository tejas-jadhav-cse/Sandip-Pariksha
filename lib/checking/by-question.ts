import {AttemptStatus, type PaperKind, Prisma} from '@prisma/client';
import {fromPacked, readPacked} from '../attempts/packed';
import {itemsOfPaper, paperHasQuestion} from '../attempts/paper-items';
import type {CurrentUser} from '../auth/current-user';
import type {SectionCode} from '../engine/blueprint';
import {prisma} from '../prisma';
import type {LockHolder} from './locks';
import {
  type QuestionFilters,
  answerKey,
  loadManualAnswers,
  needsMarkFor,
  tallyByQuestion,
} from './pending';
import {pickAnswer} from './pick';
import {type AnswerToCheck, type CheckingQuestion, keywordHints} from './service';

export type {QuestionFilters} from './pending';

/**
 * Checking one BANK question across every paper it appears in (D-61).
 *
 * The by-paper queue groups the work the way spec §12.3 describes, and for a
 * faculty-built paper that is one card for the whole class. A generated mock
 * is drawn for one student, though, so by-paper reads one card per student
 * (D-60) — and the thing those students actually have in common is not the
 * paper, it is the question: the same Q7 from the bank turns up in six
 * different mocks.
 *
 * This view is that. The same question, every answer to it, in a row — which
 * is where a mark scheme actually becomes consistent, because the model
 * answer stays on the screen while twenty answers go past it.
 *
 * Same locks, same `needsMark` rules, same keyboard flow as by-paper. Only
 * the grouping differs.
 */

export interface QuestionQueueRow {
  questionId: string;
  section: SectionCode;
  /** The first line of the question, which is how a teacher recognises it. */
  preview: string;
  chapterName: string;
  marks: number;
  /** Answers still needing a mark, across every paper it appears in. */
  pending: number;
  checked: number;
  /** How many different papers it turned up in. */
  papers: number;
}

/** Every stream, batch and kind the queue could be filtered by right now. */
export interface FilterOptions {
  streams: {id: string; name: string}[];
  batches: {id: string; name: string}[];
  kinds: PaperKind[];
}

/**
 * The bank questions with answers waiting, most waiting first.
 *
 * "Pending" means an answer somebody must read, not merely one without a
 * mark (D-58), and it is counted from the same rows and the same rule as the
 * by-paper queue, the dashboard and the sidebar badge (lib/checking/pending.ts).
 */
export async function questionQueue(filters: QuestionFilters = {}): Promise<QuestionQueueRow[]> {
  const rows = await loadManualAnswers(filters);
  if (rows.length === 0) return [];

  const tallies = tallyByQuestion(rows, await needsMarkFor(rows.map((row) => row.attemptId)));
  const byId = new Map(tallies.map((tally) => [tally.questionId, tally]));

  const questions = await prisma.question.findMany({
    where: {id: {in: [...byId.keys()]}},
    select: {
      id: true,
      type: true,
      body: true,
      marks: true,
      codeLanguage: true,
      concept: {select: {topic: {select: {chapter: {select: {name: true}}}}}},
    },
  });

  return questions
    .map((question) => {
      const entry = byId.get(question.id)!;
      return {
        questionId: question.id,
        section: sectionOf(question.type, question.codeLanguage),
        preview: firstLine(question.body),
        chapterName: question.concept.topic.chapter.name,
        marks: question.marks,
        pending: entry.pending,
        checked: entry.checked,
        papers: entry.papers,
        latest: entry.latest,
      };
    })
    .filter((row) => row.pending > 0 || row.checked > 0)
    .sort((a, b) => b.pending - a.pending || b.latest - a.latest)
    .map(({latest: _latest, ...row}) => row);
}

export interface QuestionCheckingView {
  question: CheckingQuestion;
  questions: QuestionQueueRow[];
  answer: (AnswerToCheck & {paperTitle: string}) | null;
  lockedBy: LockHolder | null;
  checked: number;
  total: number;
  reviewing: boolean;
  /** An answer before this one exists, so Previous can go there. */
  hasPrevious: boolean;
}

/**
 * One bank question, and the next answer to it that wants a mark.
 *
 * `after` is the attempt just marked or skipped, so Save-and-next and Skip
 * walk the list; `before` walks it backwards for Previous. The lock is taken
 * here exactly as it is in the by-paper view, so the two views cannot hand
 * the same answer to two teachers.
 */
export async function questionCheckingView(
  user: CurrentUser,
  questionId: string,
  options: {
    after?: string;
    before?: string;
    includeChecked?: boolean;
    filters?: QuestionFilters;
  } = {},
): Promise<QuestionCheckingView | null> {
  const question = await prisma.question.findUnique({
    where: {id: questionId},
    select: {
      id: true,
      type: true,
      body: true,
      marks: true,
      modelAnswer: true,
      markingPoints: true,
      codeLanguage: true,
      concept: {select: {topic: {select: {chapter: {select: {name: true}}}}}},
    },
  });
  if (!question || (question.type !== 'SHORT' && question.type !== 'CODE')) return null;

  const filters = options.filters ?? {};
  // The queue's own filters, batch included, so the answers walked here are
  // the ones its count was made of.
  const attemptWhere = {
    status: AttemptStatus.SUBMITTED,
    isPreview: false,
    ...(filters.since ? {submittedAt: {gte: filters.since}} : {}),
    ...(filters.batchId ? {user: {student: {batches: {some: {batchId: filters.batchId}}}}} : {}),
  } satisfies Prisma.AttemptWhereInput;
  const paperWhere = {
    ...(filters.streamId ? {streamId: filters.streamId} : {}),
    ...(filters.kind ? {kind: filters.kind} : {}),
  } satisfies Prisma.PaperWhereInput;

  const responses = await prisma.response.findMany({
    where: {questionId, attempt: {...attemptWhere, paper: paperWhere}},
    orderBy: {attempt: {submittedAt: 'asc'}},
    select: {
      attemptId: true,
      answer: true,
      timeSpentS: true,
      marksAwarded: true,
      remark: true,
      checkedAt: true,
      attempt: {
        select: {
          userId: true,
          manualPending: true,
          paper: {select: {id: true, title: true}},
        },
      },
    },
  });

  // Finished papers whose answers are packed (v2 §7) stay on this screen, so
  // the count is the whole hall's and a mark can still be re-checked.
  const packedHere = await prisma.attempt.findMany({
    where: {
      ...attemptWhere,
      answers: {not: Prisma.DbNull},
      paper: {...paperWhere, ...paperHasQuestion(questionId)},
    },
    orderBy: {submittedAt: 'asc'},
    select: {
      id: true,
      userId: true,
      manualPending: true,
      answers: true,
      paper: {select: {id: true, title: true}},
    },
  });
  for (const attempt of packedHere) {
    const entry = (readPacked(attempt.answers) ?? []).find((item) => item.q === questionId);
    if (!entry) continue;
    const row = fromPacked(attempt.id, entry);
    responses.push({
      attemptId: attempt.id,
      answer: row.answer,
      timeSpentS: row.timeSpentS,
      marksAwarded: row.marksAwarded,
      remark: row.remark,
      checkedAt: row.checkedAt,
      attempt: {userId: attempt.userId, manualPending: attempt.manualPending, paper: attempt.paper},
    });
  }

  const checked = responses.filter((response) => response.checkedAt !== null).length;
  const wanted = await needsMarkFor(responses.map((response) => response.attemptId));
  const me: LockHolder = {facultyId: user.id, name: user.faculty?.name ?? user.name};

  const {chosen, lockedBy, hasPrevious} = await pickAnswer(responses, questionId, wanted, me, {
    after: options.after,
    before: options.before,
    reviewing: options.includeChecked === true,
  });

  // Hidden by default on the screen, for fairness rather than secrecy (D-59):
  // the toggle in the header shows it.
  const student = chosen
    ? await prisma.studentProfile.findUnique({
        where: {userId: chosen.attempt.userId},
        select: {fullName: true},
      })
    : null;

  // Packed (a generated paper, D-117) or rows.
  const chosenItem = chosen
    ? (await itemsOfPaper({id: chosen.attempt.paper.id})).find(
        (item) => item.questionId === questionId,
      )
    : undefined;
  const orOption = chosenItem ? (chosenItem.orGroup === null ? null : chosenItem.position) : null;

  return {
    question: {
      questionId: question.id,
      label: sectionOf(question.type, question.codeLanguage),
      section: sectionOf(question.type, question.codeLanguage),
      body: question.body,
      marks: question.marks,
      chapterName: question.concept.topic.chapter.name,
      modelAnswer: question.modelAnswer,
      markingPoints: question.markingPoints,
      isCode: question.type === 'CODE',
    },
    questions: await questionQueue(filters),
    answer: chosen
      ? {
          attemptId: chosen.attemptId,
          questionId,
          index: responses.indexOf(chosen) + 1,
          count: responses.length,
          studentName: student?.fullName ?? null,
          answer: typeof chosen.answer === 'string' ? chosen.answer : '',
          timeSpentS: chosen.timeSpentS,
          marksAwarded: chosen.marksAwarded,
          remark: chosen.remark,
          // Reached only while reviewing: an answer outside the wanted set
          // does not count however it is marked, and the screen says so.
          counts: wanted.has(answerKey(chosen.attemptId, questionId)),
          released: !chosen.attempt.manualPending,
          isCode: question.type === 'CODE',
          codeLanguage: question.codeLanguage,
          orOption,
          hints: keywordHints(
            question.markingPoints,
            typeof chosen.answer === 'string' ? chosen.answer : '',
          ),
          paperTitle: chosen.attempt.paper.title,
        }
      : null,
    lockedBy,
    checked,
    total: responses.length,
    reviewing: options.includeChecked === true,
    hasPrevious,
  };
}

/** The streams, batches and paper kinds the queue could be narrowed by. */
export async function filterOptions(): Promise<FilterOptions> {
  const [streams, batches, kinds] = await Promise.all([
    prisma.stream.findMany({orderBy: {code: 'asc'}, select: {id: true, name: true}}),
    prisma.batch.findMany({orderBy: {name: 'asc'}, select: {id: true, name: true}}),
    prisma.paper.findMany({
      where: {attempts: {some: {status: AttemptStatus.SUBMITTED, manualPending: true}}},
      distinct: ['kind'],
      select: {kind: true},
    }),
  ]);

  return {streams, batches, kinds: kinds.map((row) => row.kind)};
}

function sectionOf(type: string, codeLanguage: string | null): SectionCode {
  if (type === 'SHORT') return 'Q7';
  // Science writes JavaScript in Q8B and HTML in Q8A; Commerce writes HTML in
  // both, so an HTML question can be either and Q8A is the honest default.
  return codeLanguage?.toUpperCase() === 'JS' ? 'Q8B' : 'Q8A';
}

function firstLine(body: string): string {
  const line = body.split('\n')[0] ?? '';
  return line.length > 90 ? `${line.slice(0, 89)}…` : line;
}
