import {describe, expect, it} from 'vitest';
import {NAV_ITEMS, selectedHref} from '../../components/shell/nav-items';

describe('selectedHref', () => {
  const student = NAV_ITEMS.student;

  it('matches the student home only on an exact path', () => {
    expect(selectedHref(student, '/s')).toBe('/s');
  });

  it('keeps the parent item selected on a child route', () => {
    expect(selectedHref(student, '/s/practice/session')).toBe('/s/practice');
  });

  it('prefers the longest matching prefix', () => {
    expect(selectedHref(student, '/s/tests/build')).toBe('/s/tests');
  });

  it('selects the item a page belongs to through alsoMatches', () => {
    expect(selectedHref(student, '/s/syllabus/SCI-3')).toBe('/s/roadmap');
  });

  it('returns nothing for a path outside the role area', () => {
    expect(selectedHref(student, '/f/students')).toBeUndefined();
  });

  it('does not select a sibling whose path merely shares a prefix', () => {
    // "/s/practiceextra" is not under "/s/practice"; it falls back to home.
    expect(selectedHref(student, '/s/practiceextra')).toBe('/s');
  });
});

describe('nav item hrefs', () => {
  it('are unique within each role', () => {
    for (const [role, items] of Object.entries(NAV_ITEMS)) {
      const hrefs = items.map((item) => item.href);
      expect(new Set(hrefs).size, role).toBe(hrefs.length);
    }
  });

  it('stay inside their role prefix', () => {
    const prefixes = {student: '/s', faculty: '/f', superAdmin: '/sa'} as const;
    for (const [role, prefix] of Object.entries(prefixes)) {
      for (const item of NAV_ITEMS[role as keyof typeof NAV_ITEMS]) {
        expect(item.href.startsWith(prefix), `${role}: ${item.href}`).toBe(true);
      }
    }
  });
});

describe('the faculty menu (D-129)', () => {
  it('is the owner’s list, in the owner’s order, and nothing else', () => {
    expect(NAV_ITEMS.faculty.map((item) => item.href)).toEqual([
      '/f',
      '/f/students',
      '/f/batches',
      '/f/structure',
      '/f/roadmaps',
      '/f/questions',
      '/f/papers',
      '/f/live',
      '/f/checking',
      '/f/reports',
      '/f/analytics',
      '/f/flags',
    ]);
  });

  it('has no /f/content item (D-123)', () => {
    expect(NAV_ITEMS.faculty.some((item) => item.href === '/f/content')).toBe(false);
  });
});
