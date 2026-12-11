import {describe, expect, it} from 'vitest';
import {type LayoutNode, layoutComplete, wrapLabel} from '../../lib/roadmaps/layout';

/**
 * The native map's geometry (M10A §7.1).
 *
 * The layout is the one part of the roadmap a student sees that we invent
 * rather than extract, so it is pinned down here: nothing overlaps, the
 * poster's sides and order are kept, and the same tree always comes out the
 * same way.
 */

function node(
  key: string,
  parentKey: string | null,
  level: LayoutNode['level'],
  order: number,
  side: 'L' | 'R' | null = null,
  label = key,
): LayoutNode {
  return {key, parentKey, level, label, side, order};
}

/** Two chapters, each with a section on both sides and leaves under them. */
function sample(): LayoutNode[] {
  const nodes: LayoutNode[] = [
    node('sci/ch1', null, 'CHAPTER', 0, null, 'Chapter 1 Advanced Web Designing'),
    node('sci/ch1/a', 'sci/ch1', 'SECTION', 1, 'L', '1.1 Web designing'),
    node('sci/ch1/a/x', 'sci/ch1/a', 'GROUP', 2, null, 'Browsers'),
    node('sci/ch1/a/x/1', 'sci/ch1/a/x', 'LEAF', 3, null, 'Chrome'),
    node('sci/ch1/a/x/2', 'sci/ch1/a/x', 'LEAF', 4, null, 'Firefox'),
    node('sci/ch1/b', 'sci/ch1', 'SECTION', 5, 'R', '1.2 Forms in HTML5'),
    node('sci/ch1/b/y', 'sci/ch1/b', 'GROUP', 6, null, 'Picker input types'),
    node('sci/ch1/b/y/1', 'sci/ch1/b/y', 'LEAF', 7, null, 'datetime-local'),
    node('sci/ch2', null, 'CHAPTER', 8, null, 'Chapter 2 Introduction to SEO'),
    node('sci/ch2/a', 'sci/ch2', 'SECTION', 9, 'R', '2.1 What is SEO'),
  ];
  return nodes;
}

function overlaps(
  a: {x: number; y: number; w: number; h: number},
  b: {x: number; y: number; w: number; h: number},
): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

describe('wrapLabel', () => {
  it('breaks on words', () => {
    expect(wrapLabel('Picker input', 122)).toEqual(['Picker input']);
    expect(wrapLabel('Picker input types', 122)).toEqual(['Picker input', 'types']);
    expect(wrapLabel('Advanced Web Designing and Scripting', 100).length).toBeGreaterThan(2);
  });

  it('breaks a long word at its hyphen, where a reader expects it', () => {
    expect(wrapLabel('datetime-local', 100)).toEqual(['datetime-', 'local']);
  });

  it('cuts a word with nowhere to break rather than letting it leave its card', () => {
    const lines = wrapLabel('supercalifragilistic', 100);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(13);
  });

  it('always gives at least one line', () => {
    expect(wrapLabel('', 100)).toEqual(['']);
  });
});

describe('layoutComplete', () => {
  const layout = layoutComplete(sample());
  const byKey = new Map(layout.nodes.map((placed) => [placed.key, placed]));

  it('places every node', () => {
    expect(layout.nodes).toHaveLength(10);
  });

  it('keeps the poster side: left sections sit left of the spine, right ones right', () => {
    expect(byKey.get('sci/ch1/a')!.x).toBeLessThan(layout.spineX);
    expect(byKey.get('sci/ch1/b')!.x).toBeGreaterThan(layout.spineX);
  });

  it('inherits the side downwards, so a left section keeps its leaves on the left', () => {
    expect(byKey.get('sci/ch1/a/x')!.x).toBeLessThan(byKey.get('sci/ch1/a')!.x);
    expect(byKey.get('sci/ch1/a/x/1')!.x).toBeLessThan(byKey.get('sci/ch1/a/x')!.x);
  });

  it('puts each column further out than the one before it', () => {
    const section = byKey.get('sci/ch1/b')!;
    const group = byKey.get('sci/ch1/b/y')!;
    const leaf = byKey.get('sci/ch1/b/y/1')!;
    expect(group.x).toBeGreaterThan(section.x + section.w);
    expect(leaf.x).toBeGreaterThan(group.x + group.w);
  });

  it('never overlaps two nodes', () => {
    for (let i = 0; i < layout.nodes.length; i += 1) {
      for (let j = i + 1; j < layout.nodes.length; j += 1) {
        const a = layout.nodes[i]!;
        const b = layout.nodes[j]!;
        expect(overlaps(a, b), `${a.key} overlaps ${b.key}`).toBe(false);
      }
    }
  });

  it('keeps the poster order top to bottom within a side', () => {
    const first = byKey.get('sci/ch1/a/x/1')!;
    const second = byKey.get('sci/ch1/a/x/2')!;
    expect(first.y).toBeLessThan(second.y);
  });

  it('stacks chapters down the spine in order', () => {
    expect(byKey.get('sci/ch1')!.y).toBeLessThan(byKey.get('sci/ch2')!.y);
    expect(layout.bands.map((band) => band.key)).toEqual(['sci/ch1', 'sci/ch2']);
  });

  it('centres a parent against its children', () => {
    const group = byKey.get('sci/ch1/a/x')!;
    const first = byKey.get('sci/ch1/a/x/1')!;
    const second = byKey.get('sci/ch1/a/x/2')!;
    const childCentre = (first.y + first.h / 2 + (second.y + second.h / 2)) / 2;
    expect(Math.abs(group.y + group.h / 2 - childCentre)).toBeLessThan(1);
  });

  it('gives one edge per parent-child link, each a cubic', () => {
    expect(layout.edges).toHaveLength(8);
    for (const edge of layout.edges) expect(edge.path).toMatch(/^M [\d.-]+ [\d.-]+ C /);
  });

  it('fits everything inside the reported canvas', () => {
    for (const placed of layout.nodes) {
      expect(placed.x).toBeGreaterThanOrEqual(0);
      expect(placed.x + placed.w).toBeLessThanOrEqual(layout.width);
      expect(placed.y + placed.h).toBeLessThanOrEqual(layout.height);
    }
  });

  it('is deterministic', () => {
    const again = layoutComplete(sample());
    expect(again.nodes).toEqual(layout.nodes);
    expect(again.edges).toEqual(layout.edges);
  });

  it('does not depend on the order the rows arrive in', () => {
    const shuffled = [...sample()].reverse();
    const other = layoutComplete(shuffled);
    expect(new Map(other.nodes.map((placed) => [placed.key, placed.y]))).toEqual(
      new Map(layout.nodes.map((placed) => [placed.key, placed.y])),
    );
  });

  it('copes with an empty roadmap', () => {
    const empty = layoutComplete([]);
    expect(empty.nodes).toEqual([]);
    expect(empty.height).toBeGreaterThan(0);
  });
});
