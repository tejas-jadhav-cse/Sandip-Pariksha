import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {extractComplete, levelOf, type CompleteNode} from '../../lib/roadmaps/extract-complete';
import type {PosterSnapshot} from '../../lib/roadmaps/types';

/**
 * The complete-syllabus poster, turned into a tree (D-75).
 *
 * The two assertions that earn their keep are the ones the brief singled out
 * from its own PDF experiments, because nearest-parent-by-y gets them wrong:
 * "Helpers" belongs to 1.2 Forms in HTML5 and not to 1.3, and "Chrome"
 * belongs to Browsers and not to HTML5. Reading the connectors gets both
 * right, and these are here so a future change cannot quietly lose that.
 */

const snapshot = JSON.parse(
  readFileSync('fixtures/roadmaps/snapshots/complete.json', 'utf8'),
) as PosterSnapshot;

const result = extractComplete(snapshot);
const byIndex = new Map(result.nodes.map((node) => [node.index, node]));

function find(label: string): CompleteNode[] {
  return result.nodes.filter((node) => node.label === label);
}

function pathOf(node: CompleteNode): string {
  const parts: string[] = [];
  let current: CompleteNode | undefined = node;
  while (current) {
    parts.unshift(current.label);
    current = current.parent === null ? undefined : byIndex.get(current.parent);
  }
  return parts.join(' › ');
}

describe('what the poster contains', () => {
  it('finds the spine where the chapter cards sit', () => {
    expect(result.spineX).toBeGreaterThan(1000);
    expect(result.spineX).toBeLessThan(1100);
  });

  it('counts the levels the poster draws', () => {
    // These are what the poster actually has. The brief estimated ~44
    // sections, 140 ± 6 groups and 428 ± 10 leaves from the PDF; sections
    // and groups land exactly, and there are 401 leaves rather than 428.
    expect(result.counts.CHAPTER).toBe(7);
    expect(result.counts.SECTION).toBe(44);
    expect(result.counts.GROUP).toBe(140);
    expect(result.counts.LEAF).toBe(401);
  });

  it('reads each chapter’s number, name and board marks off its card', () => {
    const chapters = result.nodes
      .filter((node) => node.level === 'CHAPTER' && node.chapterNumber !== null)
      .sort((a, b) => a.chapterNumber! - b.chapterNumber!);

    expect(chapters.map((chapter) => chapter.chapterNumber)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(chapters.map((chapter) => chapter.marks)).toEqual([20, 10, 15, 10, 15, 10]);
    expect(chapters[0]!.label).toBe('Advanced Web Designing');
  });

  it('reads section codes, including the ranges the poster prints', () => {
    const codes = result.nodes
      .filter((node) => node.level === 'SECTION')
      .map((node) => node.sectionCode)
      .filter(Boolean);

    expect(codes).toContain('1.2');
    expect(codes.some((code) => code!.includes('–') || code!.includes('-'))).toBe(true);
  });
});

describe('who belongs to whom', () => {
  it('gives nearly every node a parent from a real connector', () => {
    expect(result.byConnector).toBeGreaterThan(550);
    // One section at the very bottom of the Practicals band is not wired up
    // on the poster itself; the faculty review screen exists for exactly
    // this, so it is recorded rather than guessed at.
    expect(result.orphans.length).toBeLessThanOrEqual(2);
  });

  it('puts Helpers under 1.2 Forms in HTML5, not 1.3', () => {
    const helpers = find('Helpers').find((node) => pathOf(node).includes('Web Designing'));
    expect(helpers).toBeDefined();
    expect(pathOf(helpers!)).toBe('Advanced Web Designing › 1.2 Forms in HTML5 › Helpers');
  });

  it('puts Chrome under Browsers, not HTML5', () => {
    const chrome = find('Chrome');
    expect(chrome).toHaveLength(1);
    expect(pathOf(chrome[0]!)).toBe(
      'Advanced Web Designing › 1.1 Web designing › Browsers › Chrome',
    );
  });

  it('keeps the browsers together under their group', () => {
    const browsers = find('Browsers')[0]!;
    expect(browsers.children.map((index) => byIndex.get(index)!.label)).toEqual([
      'Chrome',
      'Firefox',
      'Edge',
      'Safari',
      'Opera',
    ]);
  });

  it('gives chapter 1 the nine sections the poster shows', () => {
    const chapter = result.nodes.find((node) => node.chapterNumber === 1)!;
    const codes = chapter.children.map((index) => byIndex.get(index)!.sectionCode);
    expect(codes).toHaveLength(9);
    expect(codes).toContain('1.1');
    expect(codes).toContain('1.2');
    expect(codes).toContain('1.11');
  });

  it('never lets a node be its own ancestor', () => {
    for (const node of result.nodes) {
      const seen = new Set<number>();
      let current: CompleteNode | undefined = node;
      while (current) {
        expect(seen.has(current.index)).toBe(false);
        seen.add(current.index);
        current = current.parent === null ? undefined : byIndex.get(current.parent);
      }
    }
  });

  it('never gives a node a parent from further out than itself', () => {
    for (const node of result.nodes) {
      if (node.parent === null) continue;
      const parent = byIndex.get(node.parent)!;
      if (parent.level === 'CHAPTER') continue;
      expect(parent.side).toBe(node.side);
    }
  });
});

describe('reading a card’s level off how it is drawn', () => {
  it('uses the radius the poster gives each level', () => {
    const card = (radius: number, borderWidth: number, background = 'rgb(250, 250, 250)') => ({
      index: 0,
      box: {x: 0, y: 0, w: 100, h: 20},
      style: {background, borderWidth, borderColor: 'rgb(0,0,0)', radius, key: 'k'},
      text: 'x',
      lines: ['x'],
      depth: 1,
    });

    expect(levelOf(card(20, 0))).toBe('TITLE');
    expect(levelOf(card(16, 2))).toBe('CHAPTER');
    expect(levelOf(card(12, 1))).toBe('SECTION');
    expect(levelOf(card(9, 1))).toBe('GROUP');
    expect(levelOf(card(8, 1))).toBe('LEAF');
  });

  it('tells a tinted callout from a leaf by its sign', () => {
    const callout = {
      index: 0,
      box: {x: 0, y: 0, w: 100, h: 20},
      style: {
        background: 'rgb(226, 242, 225)',
        borderWidth: 1,
        borderColor: 'rgb(106, 178, 107)',
        radius: 8,
        key: 'k',
      },
      text: '+ Higher search rank',
      lines: ['+ Higher search rank'],
      depth: 1,
    };
    expect(levelOf(callout)).toBe('CALLOUT');
    expect(levelOf({...callout, text: 'text', lines: ['text']})).toBe('LEAF');
  });

  it('keeps callouts out of the tree', () => {
    expect(result.nodes.some((node) => node.level === 'CALLOUT')).toBe(false);
    expect(result.counts.CALLOUT).toBe(27);
  });
});
