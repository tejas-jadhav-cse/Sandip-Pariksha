import {describe, expect, it} from 'vitest';
import type {OutlineItem} from '../../lib/roadmaps/outline';
import {sortByCode} from '../../lib/roadmaps/outline-order';
import {compareSectionCodes} from '../../lib/roadmaps/outline-config';

/**
 * Syllabus order for the List (M10A, owner's note).
 *
 * The poster draws its branches wherever they fit around the spine, so the
 * complete-syllabus map emits 1.2 before 1.1. The list sorts the numbered
 * ones; everything else keeps the order the author drew.
 */

function node(label: string, children: OutlineItem[] = []): OutlineItem {
  return {id: label, label, level: 0, x: 0, y: 0, w: 0, h: 0, children};
}

const labels = (items: readonly OutlineItem[]) => items.map((item) => item.label);

describe('compareSectionCodes', () => {
  it('reads a code as numbers, so 1.10 follows 1.9', () => {
    expect(compareSectionCodes('1.9', '1.10')).toBeLessThan(0);
    expect(compareSectionCodes('1.2', '1.1')).toBeGreaterThan(0);
    expect(compareSectionCodes('2.1', '10.1')).toBeLessThan(0);
  });

  it('sorts a range by where it starts', () => {
    expect(compareSectionCodes('1.5–1.7', '1.4')).toBeGreaterThan(0);
    expect(compareSectionCodes('1.5–1.7', '1.8')).toBeLessThan(0);
  });

  it('treats the same code as the same place', () => {
    expect(compareSectionCodes('3.3', '3.3')).toBe(0);
  });
});

describe('sortByCode', () => {
  it('puts numbered branches in syllabus order', () => {
    const sorted = sortByCode([
      node('1.2 Forms in HTML5'),
      node('1.11 Website hosting'),
      node('1.1 Web designing'),
      node('1.9 Image map'),
    ]);
    expect(labels(sorted)).toEqual([
      '1.1 Web designing',
      '1.2 Forms in HTML5',
      '1.9 Image map',
      '1.11 Website hosting',
    ]);
  });

  it('leaves the author’s order alone inside a section', () => {
    // A chapter poster's branches carry no codes; its order is the poster's.
    const sorted = sortByCode([
      node('1.1 Web designing', [node('HTML5'), node('Browsers')]),
      node('1.2 Forms in HTML5', [node('Form'), node('Picker input types')]),
    ]);
    expect(labels(sorted[0]!.children)).toEqual(['HTML5', 'Browsers']);
    expect(labels(sorted[1]!.children)).toEqual(['Form', 'Picker input types']);
  });

  it('leaves an unnumbered list exactly as it was', () => {
    const order = ['Web designing', 'Forms in HTML5', 'meta tag', 'CSS in HTML5'];
    expect(labels(sortByCode(order.map((label) => node(label))))).toEqual(order);
  });

  it('does not sort a list where numbering is the exception', () => {
    // One numbered branch among five is not a numbered list.
    const order = ['Intro', 'Types', '2.4 Optimizing', 'Techniques', 'Tools'];
    expect(labels(sortByCode(order.map((label) => node(label))))).toEqual(order);
  });

  it('sorts every level that is numbered, however deep', () => {
    const sorted = sortByCode([
      node('Chapter 1', [node('1.3 meta tag'), node('1.1 Web designing')]),
    ]);
    expect(labels(sorted[0]!.children)).toEqual(['1.1 Web designing', '1.3 meta tag']);
  });

  it('copes with an empty list', () => {
    expect(sortByCode([])).toEqual([]);
  });
});

describe('unnumbered siblings', () => {
  const branch = (label: string): OutlineItem => ({
    id: label,
    label,
    level: 0,
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    children: [],
  });

  it('keeps an unnumbered branch behind the one it was drawn after', () => {
    // Chapter 5 of the complete map, in the order the poster emits it. Six
    // of the nine carry codes; the other three are the author's own headings
    // and belong where they were put, not swept to one end.
    const drawn = [
      '5.1–5.3 PHP basics',
      'Control structures',
      '5.4 First code',
      '5.4.1–5.4.2 Variables and types',
      'Database connectivity',
      '5.5 String functions',
      '5.6–5.7 Arrays and functions',
      'Cookies and sessions',
      '5.8 Form handling',
    ].map(branch);

    expect(sortByCode(drawn).map((item) => item.label)).toEqual([
      '5.1–5.3 PHP basics',
      'Control structures',
      '5.4 First code',
      '5.4.1–5.4.2 Variables and types',
      'Database connectivity',
      '5.5 String functions',
      '5.6–5.7 Arrays and functions',
      'Cookies and sessions',
      '5.8 Form handling',
    ]);
  });

  it('sorts the numbered ones even when unnumbered branches sit between', () => {
    const drawn = [
      '5.8 Form handling',
      'Database connectivity',
      '5.1–5.3 PHP basics',
      '5.4 First code',
      'Control structures',
      '5.5 String functions',
    ].map(branch);

    // The old comparator returned 0 for any pair involving an unnumbered
    // branch, which is not an ordering: sort was free to do anything, and
    // left 5.8 in front of 5.4.
    expect(sortByCode(drawn).map((item) => item.label)).toEqual([
      '5.1–5.3 PHP basics',
      '5.4 First code',
      'Control structures',
      '5.5 String functions',
      '5.8 Form handling',
      'Database connectivity',
    ]);
  });

  it('leaves anything drawn before the first number at the top', () => {
    const drawn = ['What is this about?', '2.4 Optimizing', '2.2 Types of SEO'].map(branch);
    expect(sortByCode(drawn).map((item) => item.label)).toEqual([
      'What is this about?',
      '2.2 Types of SEO',
      '2.4 Optimizing',
    ]);
  });
});
