import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {extractChapter, levelOf, type ChapterNode} from '../../lib/roadmaps/extract-chapter';
import type {PosterSnapshot} from '../../lib/roadmaps/types';

/**
 * A one-shot chapter poster, turned into a tree (D-75).
 *
 * The assertion that matters most is the first: the poster prints "9
 * branches · 37 topics · 96 sub-nodes" about itself, and what we find has to
 * be those numbers. It is the one check that would notice a whole branch
 * being dropped, which no amount of spot-checking individual topics would.
 */

const snapshot = JSON.parse(
  readFileSync('fixtures/roadmaps/snapshots/ch1.json', 'utf8'),
) as PosterSnapshot;

const result = extractChapter(snapshot);
const byIndex = new Map(result.nodes.map((node) => [node.index, node]));

function find(label: string): ChapterNode | undefined {
  return result.nodes.find((node) => node.label === label);
}

describe('what the poster says about itself', () => {
  it('finds exactly the structure the header declares', () => {
    expect(result.declaredCounts).toEqual({branches: 9, topics: 37, subNodes: 96});
    expect(result.foundCounts).toEqual({branches: 9, topics: 37, subNodes: 96});
    expect(result.countsAgree).toBe(true);
  });

  it('wires nearly everything up from the connectors', () => {
    // One topic on this poster is not reachable through a connector; it is
    // recorded as an orphan for the review screen rather than guessed at.
    expect(result.orphans.length).toBeLessThanOrEqual(2);
  });
});

describe('the tree', () => {
  it('reads a section’s code, name and explanation off its card', () => {
    const section = result.nodes.find((node) => node.sectionCode === '1.2')!;
    expect(section.level).toBe('SECTION');
    expect(section.label).toBe('Forms in HTML5');
    expect(section.summary).toContain('A form collects user input');
  });

  it('puts "Picker input types" in 1.2 Forms in HTML5', () => {
    const picker = find('Picker input types')!;
    expect(picker.level).toBe('TOPIC');
    expect(byIndex.get(picker.parent!)!.sectionCode).toBe('1.2');
  });

  it('gives that topic exactly the picker types the poster lists', () => {
    const picker = find('Picker input types')!;
    expect(picker.children.map((index) => byIndex.get(index)!.label)).toEqual([
      'color',
      'date',
      'month',
      'week',
      'time',
      'datetime-local',
    ]);
  });

  it('keeps each node’s explanation as printed, never invented', () => {
    const picker = find('Picker input types')!;
    expect(picker.summary).toBe('Browser shows a ready picker, so no typing mistakes');

    const datetime = find('datetime-local')!;
    expect(datetime.level).toBe('SUBNODE');
    expect(datetime.summary).toBeTruthy();
  });

  it('never lets a node be its own ancestor', () => {
    for (const node of result.nodes) {
      const seen = new Set<number>();
      let current: ChapterNode | undefined = node;
      while (current) {
        expect(seen.has(current.index)).toBe(false);
        seen.add(current.index);
        current = current.parent === null ? undefined : byIndex.get(current.parent);
      }
    }
  });

  it('only ever parents a node to the level above it', () => {
    const rank = {SECTION: 0, TOPIC: 1, SUBNODE: 2} as const;
    for (const node of result.nodes) {
      if (node.parent === null) continue;
      const parent = byIndex.get(node.parent)!;
      expect(rank[parent.level]).toBeLessThan(rank[node.level]);
    }
  });
});

describe('callouts', () => {
  it('finds every kind the posters use', () => {
    const kinds = new Set(result.callouts.map((callout) => callout.kind));
    for (const kind of [
      'EXAM_TIP',
      'MEMORY_TRICK',
      'REAL_WORLD',
      'FROM_BOOK',
      'ADVANTAGE',
      'LIMITATION',
    ]) {
      expect(kinds).toContain(kind);
    }
  });

  it('attaches each one to the node it was printed on', () => {
    for (const callout of result.callouts) {
      expect(byIndex.has(callout.nodeIndex)).toBe(true);
      expect(callout.text.length).toBeGreaterThan(0);
    }
  });

  it('keeps the exam tip with its own section', () => {
    const section = result.nodes.find((node) => node.sectionCode === '1.2')!;
    const tip = result.callouts.find(
      (callout) => callout.nodeIndex === section.index && callout.kind === 'EXAM_TIP',
    );
    expect(tip?.text).toContain('input types');
  });

  it('does not leave an advantage card labelled with its own pill word', () => {
    // Twelve cards open with "+ Advantage"; taking that as the label would
    // give a dozen nodes the same name and lose every real title.
    const labels = result.nodes.map((node) => node.label);
    expect(labels.filter((label) => /^[+−–-]\s*(advantage|limitation)/i.test(label))).toEqual([]);
    expect(find('Built-in validation')).toBeDefined();
  });
});

describe('regions', () => {
  it('finds the comparison tables', () => {
    const tables = result.regions.filter((region) => region.kind === 'COMPARE_TABLE');
    expect(tables.length).toBeGreaterThanOrEqual(8);
    expect(tables.map((table) => table.label)).toContain('ID vs Class');
  });

  it('keeps the credits as a region of their own (R-1)', () => {
    const credits = result.regions.filter((region) => region.kind === 'CREDITS');
    expect(credits).toHaveLength(1);
    expect(credits[0]!.label).toContain('Tejas Jadhav');
  });
});

describe('reading a card’s level', () => {
  const card = (radius: number, borderWidth: number, w: number) => ({
    index: 0,
    box: {x: 0, y: 0, w, h: 20},
    style: {
      background: 'rgb(255,255,255)',
      borderWidth,
      borderColor: 'rgb(0,0,0)',
      radius,
      key: 'k',
    },
    text: 'x',
    lines: ['x'],
    depth: 1,
  });

  it('uses radius and width together', () => {
    expect(levelOf(card(14, 2, 220))).toBe('SECTION');
    expect(levelOf(card(12, 1, 276))).toBe('TOPIC');
    expect(levelOf(card(10, 1, 227))).toBe('SUBNODE');
  });

  it('keeps a comparison table out of the tree', () => {
    // Drawn like a section but twice as wide with a heavier border.
    expect(levelOf(card(14, 4, 508))).toBeNull();
  });

  it('keeps a pill out of the tree', () => {
    expect(levelOf(card(999, 0, 63))).toBeNull();
  });
});
