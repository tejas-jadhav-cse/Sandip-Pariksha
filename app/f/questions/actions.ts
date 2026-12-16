'use server';

import {Difficulty, PubStatus, QSource} from '@prisma/client';
import {revalidatePath} from 'next/cache';
import {z} from 'zod';
import {requireAction} from '@/lib/auth/current-user';
import {QUESTION_TYPES, type QuestionTypeCode} from '@/lib/questions/definition';
import {
  QuestionError,
  commitQuestionImport,
  deleteQuestion,
  questionDetail,
  saveQuestion,
  setQuestionStatus,
} from '@/lib/questions/service';
import type {QuestionDetailView} from '@/components/questions/types';
import {ConceptError, mergeConcepts, renameConcept} from '@/lib/questions/concepts';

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

export interface QuestionActionState {
  ok: boolean;
  message?: string;
  /** How many rows an import created, or how many questions a bulk change hit. */
  count?: number;
  questionId?: string;
  detail?: QuestionDetailView;
}

function fail(message: string): QuestionActionState {
  return {ok: false, message};
}

function refreshed(): void {
  revalidatePath('/f/questions');
}

export async function confirmQuestionImport(
  _previous: QuestionActionState,
  formData: FormData,
): Promise<QuestionActionState> {
  const me = await requireAction('questions.manage');

  const jobId = String(formData.get('jobId') ?? '');
  if (!jobId) return fail('That import is no longer available');

  try {
    const result = await commitQuestionImport(me.id, jobId);
    refreshed();
    return {ok: true, count: result.created};
  } catch (error) {
    if (error instanceof QuestionError) return fail(error.message);
    throw error;
  }
}

export async function loadQuestionAction(
  _previous: QuestionActionState,
  formData: FormData,
): Promise<QuestionActionState> {
  await requireAction('questions.manage');

  const id = String(formData.get('id') ?? '');
  if (!id) return fail('That question is no longer there');

  const detail = await questionDetail(id);
  if (!detail) return fail('That question is no longer there');

  return {ok: true, questionId: id, detail: detail as QuestionDetailView};
}

const saved = z.object({
  id: z.string().optional(),
  conceptId: z.string().min(1, 'Choose a concept'),
  type: z.enum(QUESTION_TYPES),
  body: z.string().trim().min(1, 'Write the question'),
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
    return fail(parsed.error.issues[0]?.message ?? 'Check the question and try again');
  }
  const input = parsed.data;

  const options = lines(input.options);
  const problem = checkAnswer(input.type, input.answerKey ?? '', options);
  if (problem) return fail(problem);

  try {
    const id = await saveQuestion(me.id, {
      id: input.id || undefined,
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
    if (error instanceof QuestionError) return fail(error.message);
    throw error;
  }
}

export async function setQuestionStatusAction(
  _previous: QuestionActionState,
  formData: FormData,
): Promise<QuestionActionState> {
  const me = await requireAction('questions.approve');

  const ids = formData.getAll('id').map(String).filter(Boolean);
  const status = String(formData.get('status') ?? '');
  if (ids.length === 0) return fail('Choose some questions first');
  if (
    status !== PubStatus.PUBLISHED &&
    status !== PubStatus.DRAFT &&
    status !== PubStatus.ARCHIVED
  ) {
    return fail('That is not a status');
  }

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
  if (!id) return fail('That question is no longer there');

  try {
    await deleteQuestion(me.id, id);
    refreshed();
    return {ok: true};
  } catch (error) {
    if (error instanceof QuestionError) return fail(error.message);
    throw error;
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
function checkAnswer(type: QuestionTypeCode, raw: string, options: string[]): string | null {
  const text = raw.trim();

  switch (type) {
    case 'FIB':
    case 'MATCH':
      return text === '' ? 'Write the answer' : null;
    case 'TF':
      return ['true', 'false'].includes(text.toLowerCase()) ? null : 'Choose True or False';
    case 'MCQ1':
    case 'MCQ2':
    case 'MCQ3': {
      const wanted = type === 'MCQ1' ? 1 : type === 'MCQ2' ? 2 : 3;
      const least = type === 'MCQ1' ? 4 : type === 'MCQ2' ? 5 : 6;
      if (options.length < least) return `A ${type} question needs at least ${least} options`;
      const indexes = lettersToIndexes(text);
      if (indexes.length !== wanted) {
        return `Choose exactly ${wanted} correct ${wanted === 1 ? 'option' : 'options'}`;
      }
      if (indexes.some((index) => index >= options.length)) {
        return 'One of the correct answers is not one of the options';
      }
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
    if (error instanceof ConceptError) return fail(error.message);
    throw error;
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
    if (error instanceof ConceptError) return fail(error.message);
    throw error;
  }
}
