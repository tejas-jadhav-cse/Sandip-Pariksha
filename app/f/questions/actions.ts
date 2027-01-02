'use server';

import {Difficulty, PubStatus, QSource} from '@prisma/client';
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {QUESTION_TYPES, type QuestionTypeCode} from '@/lib/questions/definition';
import {
  QuestionError,
  type QuestionErrorCode,
  commitQuestionImport,
  deleteQuestion,
  questionDetail,
  questionIdsMatching,
  saveQuestion,
  setQuestionStatus,
} from '@/lib/questions/service';
import type {QuestionDetailView} from '@/components/questions/types';
import {
  ConceptError,
  type ConceptErrorCode,
  mergeConcepts,
  renameConcept,
} from '@/lib/questions/concepts';
import {type QuestionSearch, resolveQuestionSearch} from './filters';

/**
 * Everything the question bank posts (spec §12.3, §13.2).
 *
 * The workbook itself goes to `/api/questions/upload` — spec §0.8 puts uploads
 * in route handlers, and an action's body is capped well below a bank with
 * diagrams in it. Everything here is small.
 *
 * `questions.manage` or `questions.approve` is re-checked on every one of
 * these. The layout guard decides what renders; a server action is its own
 * entry point (spec §16).
 */

/**
 * Why an action was refused: a message key under `questions.error`, so the
 * Marathi screen says it in Marathi. (`message` is what the upload route
 * handler answers with; the actions never set it.)
 */
export type QuestionActionError =
  | QuestionErrorCode
  | ConceptErrorCode
  | 'chooseConcept'
  | 'writeQuestion'
  | 'chooseSome'
  | 'notAStatus'
  | 'writeAnswer'
  | 'chooseTrueFalse'
  | 'needOptions'
  | 'chooseCorrect'
  | 'correctNotOption'
  | 'networkFailed'
  | 'failed';

export interface QuestionActionState {
  ok: boolean;
  error?: QuestionActionError;
  values?: Record<string, string | number>;
  message?: string;
  /** How many rows an import created, or how many questions a bulk change hit. */
  count?: number;
  questionId?: string;
  detail?: QuestionDetailView;
}

function fail(
  error: QuestionActionError,
  values?: Record<string, string | number>,
): QuestionActionState {
  return {ok: false, error, values};
}

/** A refusal from the bank or the concept tools, as a key the screen translates. */
function refused(error: unknown): QuestionActionState {
  if (error instanceof QuestionError || error instanceof ConceptError) return fail(error.code);
  throw error;
}

function refreshed(): void {
  revalidatePath('/f/questions');
}

export async function confirmQuestionImport(
  _previous: QuestionActionState,
  formData: FormData,
): Promise<QuestionActionState> {
  // The rows go in approved, so it is the approver's capability that counts.
  const me = await requireAction('questions.approve');

  const jobId = String(formData.get('jobId') ?? '');
  if (!jobId) return fail('importGone');

  try {
    const result = await commitQuestionImport(me.id, jobId);
    refreshed();
    revalidatePath('/f/papers');
    return {ok: true, count: result.created};
  } catch (error) {
    return refused(error);
  }
}

export async function loadQuestionAction(
  _previous: QuestionActionState,
  formData: FormData,
): Promise<QuestionActionState> {
  await requireAction('questions.manage');

  const id = String(formData.get('id') ?? '');
  if (!id) return fail('questionGone');

  const detail = await questionDetail(id);
  if (!detail) return fail('questionGone');

  return {ok: true, questionId: id, detail: detail as QuestionDetailView};
}

/** Corrects a question already in the bank; new ones come from the workbook (D-171). */
const saved = z.object({
  id: z.string().min(1),
  conceptId: z.string().min(1),
  type: z.enum(QUESTION_TYPES),
  body: z.string().trim().min(1),
  options: z.string().optional(),
  distractors: z.string().optional(),
  answerKey: z.string().optional(),
  acceptedAnswers: z.string().optional(),
  modelAnswer: z.string().optional(),
  markingPoints: z.string().optional(),
  explanation: z.string().optional(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']),
  source: z.enum(['FACULTY', 'PYQ', 'MODEL_PAPER', 'TEXTBOOK']),
  pyqYear: z.string().optional(),
  codeLanguage: z.string().optional(),
});

export async function saveQuestionAction(
  _previous: QuestionActionState,
  formData: FormData,
): Promise<QuestionActionState> {
  const me = await requireAction('questions.manage');

  const parsed = saved.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return fail(
      field === 'conceptId' ? 'chooseConcept' : field === 'body' ? 'writeQuestion' : 'failed',
    );
  }
  const input = parsed.data;

  const options = lines(input.options);
  const problem = checkAnswer(input.type, input.answerKey ?? '', options);
  if (problem) return problem;

  try {
    const id = await saveQuestion(me.id, {
      id: input.id,
      conceptId: input.conceptId,
      type: input.type,
      body: input.body.trim(),
      options,
      distractors: lines(input.distractors),
      answerKey: answerKeyFor(input.type, input.answerKey ?? ''),
      acceptedAnswers: lines(input.acceptedAnswers),
      modelAnswer: input.modelAnswer?.trim() || null,
      markingPoints: lines(input.markingPoints),
      explanation: input.explanation?.trim() || null,
      difficulty: Difficulty[input.difficulty],
      source: QSource[input.source],
      pyqYear: input.pyqYear?.trim() || null,
      codeLanguage: input.type === 'CODE' ? (input.codeLanguage ?? 'HTML') : null,
    });
    refreshed();
    return {ok: true, questionId: id};
  } catch (error) {
    return refused(error);
  }
}

export async function setQuestionStatusAction(
  _previous: QuestionActionState,
  formData: FormData,
): Promise<QuestionActionState> {
  const me = await requireAction('questions.approve');

  const ids = formData.getAll('id').map(String).filter(Boolean);
  const status = String(formData.get('status') ?? '');
  if (ids.length === 0) return fail('chooseSome');
  if (!isBulkStatus(status)) return fail('notAStatus');

  const count = await setQuestionStatus(me.id, ids, status);
  refreshed();
  return {ok: true, count};
}

type BulkStatus = typeof PubStatus.PUBLISHED | typeof PubStatus.DRAFT | typeof PubStatus.ARCHIVED;

function isBulkStatus(status: string): status is BulkStatus {
  return (
    status === PubStatus.PUBLISHED || status === PubStatus.DRAFT || status === PubStatus.ARCHIVED
  );
}

/**
 * "Select all N matching": the same change for every question the page's
 * address matches. The address is resolved here again, exactly as the page
 * resolves it, so the action can only reach the rows the teacher was shown
 * the count of — never ids a browser chose to send.
 */
export async function setQuestionStatusForSearchAction(
  query: QuestionSearch,
  status: string,
): Promise<QuestionActionState> {
  const me = await requireAction('questions.approve');
  if (!isBulkStatus(status)) return fail('notAStatus');

  const {subject, filters} = await resolveQuestionSearch(query);
  if (!subject) return fail('chooseSome');

  const ids = await questionIdsMatching(filters);
  if (ids.length === 0) return fail('chooseSome');

  const count = await setQuestionStatus(me.id, ids, status);
  refreshed();
  return {ok: true, count};
}

export async function deleteQuestionAction(
  _previous: QuestionActionState,
  formData: FormData,
): Promise<QuestionActionState> {
  const me = await requireAction('questions.manage');

  const id = String(formData.get('id') ?? '');
  if (!id) return fail('questionGone');

  try {
    await deleteQuestion(me.id, id);
    refreshed();
    return {ok: true};
  } catch (error) {
    return refused(error);
  }
}

// ---------------------------------------------------------------------------
// The answer field
// ---------------------------------------------------------------------------

/**
 * The editor posts one `answerKey` string whatever the type, because a form
 * field is a string; this turns it back into the shape the column holds.
 *
 * MCQ answers are posted as letters, the way a teacher reads them off the
 * screen, and stored as indexes into `options` (spec §7).
 */
function answerKeyFor(type: QuestionTypeCode, raw: string): unknown {
  const text = raw.trim();
  switch (type) {
    case 'FIB':
    case 'MATCH':
      return text;
    case 'TF':
      return text.toLowerCase() === 'true';
    case 'MCQ1':
      return lettersToIndexes(text)[0] ?? 0;
    case 'MCQ2':
    case 'MCQ3':
      return lettersToIndexes(text);
    default:
      return null;
  }
}

function lettersToIndexes(text: string): number[] {
  return [
    ...new Set(
      text
        .toUpperCase()
        .split(/[^A-Z]+/)
        .filter((letter) => letter !== '')
        .map((letter) => letter.charCodeAt(0) - 65),
    ),
  ]
    .filter((index) => index >= 0 && index < 26)
    .sort((a, b) => a - b);
}

/** The checks the editor's own hints make, enforced where it counts. */
function checkAnswer(
  type: QuestionTypeCode,
  raw: string,
  options: string[],
): QuestionActionState | null {
  const text = raw.trim();

  switch (type) {
    case 'FIB':
    case 'MATCH':
      return text === '' ? fail('writeAnswer') : null;
    case 'TF':
      return ['true', 'false'].includes(text.toLowerCase()) ? null : fail('chooseTrueFalse');
    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3': {
      const wanted = type === 'MCQ1' ? 1 : type === 'MCQ2' ? 2 : 3;
      const least = type === 'MCQ1' ? 4 : type === 'MCQ2' ? 5 : 6;
      if (options.length < least) return fail('needOptions', {type, least});
      const indexes = lettersToIndexes(text);
      if (indexes.length !== wanted) return fail('chooseCorrect', {count: wanted});
      if (indexes.some((index) => index >= options.length)) return fail('correctNotOption');
      return null;
    }
    default:
      return null;
  }
}

function lines(text: string | undefined): string[] {
  return (text ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

// ---------------------------------------------------------------------------
// The tag picker: rename or merge a concept (D-123)
// ---------------------------------------------------------------------------

export async function renameConceptAction(
  conceptId: string,
  name: string,
): Promise<QuestionActionState> {
  const me = await requireAction('questions.manage');
  try {
    await renameConcept(me.id, conceptId, name);
    refreshed();
    return {ok: true};
  } catch (error) {
    return refused(error);
  }
}

export async function mergeConceptAction(
  fromId: string,
  intoId: string,
): Promise<QuestionActionState> {
  const me = await requireAction('questions.manage');
  try {
    const {questionsMoved} = await mergeConcepts(me.id, fromId, intoId);
    refreshed();
    return {ok: true, count: questionsMoved};
  } catch (error) {
    return refused(error);
  }
}
