/**
 * The question bank's address bar, read (spec §12.3).
 *
 * Every filter, the search and the page number live in the URL, so "the Q4
 * questions still waiting on chapter 3, page 2" is a link a teacher can send,
 * and the query runs in the database instead of over a capped download.
 * Pure, so it is unit-tested; `app/f/questions/filters.ts` turns the result
 * into database filters.
 */

/** Rows per page of the bank. */
export const QUESTION_PAGE_SIZE = 50;

/** The quick filter "Waiting for approval": drafts and edits sent back for review. */
export const WAITING = 'WAITING';

const STATUSES = ['DRAFT', 'IN_REVIEW', 'PUBLISHED', 'RESERVED', 'ARCHIVED'] as const;
export type BankStatus = (typeof STATUSES)[number];

/** The status filter: one status, or the two that mean "waiting for approval". */
export function statusFilter(value: string | undefined): {
  status?: BankStatus;
  statuses?: BankStatus[];
} {
  if (value === WAITING) return {statuses: ['DRAFT', 'IN_REVIEW']};
  return STATUSES.includes(value as BankStatus) ? {status: value as BankStatus} : {};
}

/** A page number from the URL: a whole number from 1, anything else is page 1. */
export function pageNumber(value: string | undefined): number {
  const page = Number(value);
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

/** The last page there is, so a link to page 9 of 3 shows page 3. */
export function clampPage(page: number, total: number, size = QUESTION_PAGE_SIZE): number {
  return Math.min(page, Math.max(1, Math.ceil(total / size)));
}

/** A search term from the URL, trimmed, at most 100 characters. */
export function searchTerm(value: string | undefined): string | undefined {
  const term = value?.trim().slice(0, 100);
  return term ? term : undefined;
}

/** A search parameter is whatever the URL says; only a real enum value passes. */
export function asEnum<T extends Record<string, string>>(
  values: T,
  wanted: string | undefined,
): T[keyof T] | undefined {
  if (!wanted) return undefined;
  return Object.values(values).includes(wanted) ? (wanted as T[keyof T]) : undefined;
}
