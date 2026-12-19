import type {Prisma} from '@prisma/client';

const LETTERS = 'ABCDEF';

/**
 * A question's answer as one line for a teacher's eyes — the paper preview
 * and the paper builder (D-126). "B. autoplay, D. loop" for a multiple
 * choice, the right item for a match pair, the model answer for Q7/Q8.
 */
export function answerText(
  type: string,
  key: Prisma.JsonValue,
  options: string[],
  modelAnswer: string | null,
): string {
  if (type === 'TF') return key === true ? 'True' : 'False';
  if (type === 'MCQ1' && typeof key === 'number') return `${LETTERS[key]}. ${options[key] ?? ''}`;
  if (Array.isArray(key)) {
    return (key as number[])
      .map((index) => `${LETTERS[index]}. ${options[index] ?? ''}`)
      .join(', ');
  }
  if (typeof key === 'string') return key;
  return modelAnswer ?? '—';
}
