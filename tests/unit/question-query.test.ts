import {describe, expect, it} from 'vitest';
import {
  QUESTION_PAGE_SIZE,
  asEnum,
  clampPage,
  pageNumber,
  searchTerm,
  statusFilter,
} from '../../lib/questions/query';

describe('the question bank URL', () => {
  it('reads "waiting for approval" as drafts and edits sent back for review', () => {
    expect(statusFilter('WAITING')).toEqual({statuses: ['DRAFT', 'IN_REVIEW']});
    expect(statusFilter('PUBLISHED')).toEqual({status: 'PUBLISHED'});
    expect(statusFilter('published')).toEqual({});
    expect(statusFilter(undefined)).toEqual({});
  });

  it('reads a page number, and anything else as page 1', () => {
    expect(pageNumber('3')).toBe(3);
    expect(pageNumber('0')).toBe(1);
    expect(pageNumber('-2')).toBe(1);
    expect(pageNumber('2.5')).toBe(1);
    expect(pageNumber('abc')).toBe(1);
    expect(pageNumber(undefined)).toBe(1);
  });

  it('keeps a page inside the results', () => {
    expect(clampPage(9, 120)).toBe(Math.ceil(120 / QUESTION_PAGE_SIZE));
    expect(clampPage(2, 120)).toBe(2);
    expect(clampPage(4, 0)).toBe(1);
  });

  it('trims the search and drops an empty one', () => {
    expect(searchTerm('  video tag  ')).toBe('video tag');
    expect(searchTerm('   ')).toBeUndefined();
    expect(searchTerm('x'.repeat(150))).toHaveLength(100);
  });

  it('lets only a real enum value through', () => {
    const TYPES = {FIB: 'FIB', TF: 'TF'} as const;
    expect(asEnum(TYPES, 'TF')).toBe('TF');
    expect(asEnum(TYPES, 'tf')).toBeUndefined();
    expect(asEnum(TYPES, undefined)).toBeUndefined();
  });
});
