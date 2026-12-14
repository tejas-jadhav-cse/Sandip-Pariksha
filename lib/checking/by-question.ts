import {AttemptStatus, type PaperKind, Prisma} from '@prisma/client';
import {fromPacked, readPacked} from '../attempts/packed';
import {itemsOfPaper, itemsOfPapers, paperHasQuestion} from '../attempts/paper-items';
import type {CurrentUser} from '../auth/current-user';
import type {SectionCode} from '../engine/blueprint';
import {type ManualResponse, manualTotal} from '../engine/score';
import {prisma} from '../prisma';
import {scoringRules} from '../scoring';
import {type LockHolder, heldLocks, takeLock} from './locks';
import {
  DEFAULT_SHORT_ATTEMPT,
  type AnswerToCheck,
  type CheckingQuestion,
  keywordHints,
} from './service';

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

export interface QuestionFilters {
  streamId?: string;
  batchId?: string;
  kind?: PaperKind;
  /** Papers submitted on or after this day. */
  since?: Date;
}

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
 * The bank questions with answers waiting, newest paper first.
 *
 * One query for the candidate responses and then the per-attempt
 * `needsMark` rules on top: "pending" has to mean an answer somebody must
 * read, not merely one without a mark (D-58).
 */
export async function questionQueue(filters: QuestionFilters = {}): Promise<QuestionQueueRow[]> {
  const responses = await prisma.response.findMany({
    where: {
      question: {type: {in: ['SHORT', 'CODE']}},
      attempt: {
        status: AttemptStatus.SUBMITTED,
        isPreview: false,
        ...(filters.since ? {submittedAt: {gte: filters.since}} : {}),
        paper: {
          ...(filters.streamId ? {streamId: filters.streamId} : {}),
          ...(filters.kind ? {kind: filters.kind} : {}),
        },
        ...(filters.batchId
          ? {user: {student: {batches: {some: {batchId: filters.batchId}}}}}
          : {}),
      },
    },
    select: {
      questionId: true,
      attemptId: true,
      checkedAt: true,
      attempt: {select: {paperId: true, submittedAt: true}},
    },
  });

  // Finished papers whose answers are packed (v2 §7) still count as checked.
  const packedAttempts = await prisma.attempt.findMany({
    where: {
      status: AttemptStatus.SUBMITTED,
      isPreview: false,
      answers: {not: Prisma.DbNull},
      ...(filters.since ? {submittedAt: {gte: filters.since}} : {}),
      paper: {
        ...(filters.streamId ? {streamId: filters.streamId} : {}),
        ...(filters.kind ? {kind: filters.kind} : {}),
      },
      ...(filters.batchId ? {user: {student: {batches: {some: {batchId: filters.batchId}}}}} : {}),
    },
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
      responses.push({
        questionId: entry.q,
        attemptId: attempt.id,
        checkedAt: entry.at ? new Date(entry.at) : null,
        attempt: {paperId: attempt.paperId, submittedAt: attempt.submittedAt},
      });
    }
  }

  if (responses.length === 0) return [];

  const needs = await needsMarkFor(responses.map((response) => response.attemptId));

  const rows = new Map<
    string,
    {pending: number; checked: number; papers: Set<string>; latest: number}
  >();

  for (const response of responses) {
    const entry = rows.get(response.questionId) ?? {
      pending: 0,
      checked: 0,
      papers: new Set<string>(),
      latest: 0,
    };
    entry.papers.add(response.attempt.paperId);
    entry.latest = Math.max(entry.latest, response.attempt.submittedAt?.getTime() ?? 0);

    if (response.checkedAt) entry.checked += 1;
    else if (needs.has(`${response.attemptId}:${response.questionId}`)) entry.pending += 1;

    rows.set(response.questionId, entry);
  }

  const questions = await prisma.question.findMany({
    where: {id: {in: [...rows.keys()]}},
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
      const entry = rows.get(question.id)!;
      return {
        questionId: question.id,
        section: sectionOf(question.type, question.codeLanguage),
        preview: firstLine(question.body),
        chapterName: question.concept.topic.chapter.name,
        marks: question.marks,
        pending: entry.pending,
        checked: entry.checked,
        papers: entry.papers.size,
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
}

/**
 * One bank question, and the next answer to it that wants a mark.
 *
 * `after` is the attempt just marked, so Save-and-next walks the list; the
 * lock is taken here exactly as it is in the by-paper view, so the two views
 * cannot hand the same answer to two teachers.
 */
export async function questionCheckingView(
  user: CurrentUser,
  questionId: string,
  options: {after?: string; includeChecked?: boolean; filters?: QuestionFilters} = {},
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
  const responses = await prisma.response.findMany({
    where: {
      questionId,
      attempt: {
        status: AttemptStatus.SUBMITTED,
        isPreview: false,
        ...(filters.since ? {submittedAt: {gte: filters.since}} : {}),
        paper: {
          ...(filters.streamId ? {streamId: filters.streamId} : {}),
          ...(filters.kind ? {kind: filters.kind} : {}),
        },
      },
    },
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
          paper: {select: {id: true, title: true}},
        },
      },
    },
  });

  // Finished papers whose answers are packed (v2 §7) stay on this screen, so
  // the count is the whole hall's and a mark can still be re-checked.
  const packedHere = await prisma.attempt.findMany({
    where: {
      status: AttemptStatus.SUBMITTED,
      isPreview: false,
      answers: {not: Prisma.DbNull},
      ...(filters.since ? {submittedAt: {gte: filters.since}} : {}),
      paper: {
        ...(filters.streamId ? {streamId: filters.streamId} : {}),
        ...(filters.kind ? {kind: filters.kind} : {}),
        ...paperHasQuestion(questionId),
      },
    },
    orderBy: {submittedAt: 'asc'},
    select: {
      id: true,
      userId: true,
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
      attempt: {userId: attempt.userId, paper: attempt.paper},
    });
  }

  const checked = responses.filter((response) => response.checkedAt !== null).length;
  const needs = await needsMarkFor(responses.map((response) => response.attemptId));
  const locks = await heldLocks(
    responses.map((response) => ({attemptId: response.attemptId, questionId})),
  );
  const me: LockHolder = {facultyId: user.id, name: user.faculty?.name ?? user.name};

  const startAt = options.after
    ? responses.findIndex((response) => response.attemptId === options.after) + 1
    : 0;

  let chosen: (typeof responses)[number] | null = null;
  let lockedBy: LockHolder | null = null;

  for (let step = 0; step < responses.length; step += 1) {
    const response = responses[(startAt + step) % responses.length]!;
    if (response.checkedAt && !options.includeChecked) continue;
    if (!needs.has(`${response.attemptId}:${questionId}`) && !options.includeChecked) continue;

    const held = locks.get(`${response.attemptId}:${questionId}`);
    if (held && held.facultyId !== me.facultyId) {
      lockedBy ??= held;
      continue;
    }

    const taken = await takeLock(response.attemptId, questionId, me);
    if (!taken.ok) {
      lockedBy ??= taken.heldBy;
      continue;
    }

    chosen = response;
    break;
  }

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
          // Names are hidden on this screen for the same reason as the other
          // one, and across papers there is even less reason to show them.
          studentName: null,
          answer: typeof chosen.answer === 'string' ? chosen.answer : '',
          timeSpentS: chosen.timeSpentS,
          marksAwarded: chosen.marksAwarded,
          remark: chosen.remark,
          counts: true,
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

/** `${attemptId}:${questionId}` for every answer somebody still has to read. */
/**
 * Which answers across these attempts still owe a mark, and which count.
 *
 * Batched on purpose. The obvious shape — load one attempt's manual
 * responses, work out its total, repeat — is two queries per attempt, and
 * this list is every pending paper in the college. At ninety attempts that
 * was 295 ms and the only thing on these screens over 40; at a real intake
 * it is thousands of round trips and seconds of staring at a spinner.
 *
 * So it is three queries regardless of how many attempts there are, and
 * `manualTotal` — which is pure — runs over the rows in memory.
 */
async function needsMarkFor(attemptIds: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  const ids = [...new Set(attemptIds)];
  if (ids.length === 0) return out;

  const rules = await scoringRules();

  const attempts = await prisma.attempt.findMany({
    where: {id: {in: ids}},
    select: {
      id: true,
      paperId: true,
      paper: {
        select: {streamId: true},
      },
    },
  });
  if (attempts.length === 0) return out;

  const responses = await prisma.response.findMany({
    where: {attemptId: {in: ids}},
    select: {
      attemptId: true,
      questionId: true,
      answer: true,
      marksAwarded: true,
      checkedAt: true,
    },
  });
  // And the packed ones (v2 §7).
  for (const attempt of await prisma.attempt.findMany({
    where: {id: {in: ids}, answers: {not: Prisma.DbNull}},
    select: {id: true, answers: true},
  })) {
    for (const entry of readPacked(attempt.answers) ?? []) {
      const row = fromPacked(attempt.id, entry);
      responses.push({
        attemptId: attempt.id,
        questionId: row.questionId,
        answer: row.answer,
        marksAwarded: row.marksAwarded,
        checkedAt: row.checkedAt,
      });
    }
  }

  const byAttempt = new Map<string, Map<string, (typeof responses)[number]>>();
  for (const response of responses) {
    const map = byAttempt.get(response.attemptId) ?? new Map();
    map.set(response.questionId, response);
    byAttempt.set(response.attemptId, map);
  }

  // How many of Q7's eight count, per course rather than per paper: the
  // blueprint belongs to the course's subject, so papers of one course share
  // the answer.
  // Packed (generated papers, D-117) or rows.
  const itemsByPaper = await itemsOfPapers(attempts.map((attempt) => attempt.paperId));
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

  for (const attempt of attempts) {
    const manualItems = (itemsByPaper.get(attempt.paperId) ?? []).filter(
      (item) => item.section === 'Q7' || item.section.startsWith('Q8'),
    );
    if (manualItems.length === 0) continue;

    const answers = byAttempt.get(attempt.id);
    const manual: ManualResponse[] = manualItems.map((item) => {
      const response = answers?.get(item.questionId);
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

    const total = manualTotal(
      manual,
      shortByStream.get(attempt.paper.streamId) ?? DEFAULT_SHORT_ATTEMPT,
      rules,
    );
    for (const id of [...total.needsMark, ...total.counted]) {
      out.add(`${attempt.id}:${id}`);
    }
  }

  return out;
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
