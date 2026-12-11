import {buildGraph, type GraphNode} from './graph';
import type {Box, PosterCard, PosterSnapshot} from './types';

/**
 * The complete-syllabus poster: one mind map of the whole subject.
 *
 * Each level is drawn differently and the poster is consistent about it, so
 * the level is read off the card rather than inferred from where it sits:
 *
 * | level   | radius | border | width |
 * | ------- | ------ | ------ | ----- |
 * | title   | 20     | 0      | 308   |
 * | chapter | 16     | 2      | 272   |
 * | section | 12     | 1      | 245   |
 * | group   | 9      | 1      | 236   |
 * | leaf    | 8      | 1      | 218   |
 *
 * The border colour is the chapter's accent, which means a node knows which
 * chapter it belongs to without walking the tree — useful when a connector
 * is missing and we need a sanity check.
 *
 * Pure: give it a snapshot, get a tree.
 */

export type CompleteLevel = 'TITLE' | 'CHAPTER' | 'SECTION' | 'GROUP' | 'LEAF' | 'CALLOUT';

export interface CompleteNode {
  index: number;
  level: CompleteLevel;
  label: string;
  /** "1.2", "1.5–1.7" when the label starts with one. */
  sectionCode: string | null;
  /** Chapter number, where the label states it. */
  chapterNumber: number | null;
  /** Board marks, which the chapter cards print. */
  marks: number | null;
  /** Which side of the spine, for the native map layout. */
  side: 'L' | 'R';
  accent: string;
  box: Box;
  parent: number | null;
  children: number[];
  via: GraphNode['via'];
  lines: string[];
}

export interface CompleteResult {
  spineX: number;
  nodes: CompleteNode[];
  counts: Record<CompleteLevel, number>;
  orphans: number[];
  byConnector: number;
  bySpan: number;
}

const RANK: Record<CompleteLevel, number> = {
  TITLE: 0,
  CHAPTER: 1,
  SECTION: 2,
  GROUP: 3,
  LEAF: 4,
  CALLOUT: 5,
};

/** A callout is leaf-shaped but tinted and starts with its own sign. */
const CALLOUT_SIGN = /^[+−–-]\s/;

export function levelOf(card: PosterCard): CompleteLevel {
  const {radius, borderWidth} = card.style;

  if (radius >= 18) return 'TITLE';
  if (radius >= 14 && borderWidth >= 2) return 'CHAPTER';
  if (radius >= 11) return 'SECTION';
  if (radius >= 9) return 'GROUP';

  // Leaf-shaped. A tinted one carrying a sign is a callout, not a topic.
  const tinted = card.style.background !== 'rgb(250, 250, 250)';
  if (tinted && CALLOUT_SIGN.test(card.text)) return 'CALLOUT';
  return 'LEAF';
}

export function extractComplete(snapshot: PosterSnapshot): CompleteResult {
  const spineX = findSpine(snapshot);

  const graph = buildGraph(snapshot, {
    isRoot: (card) => {
      const level = levelOf(card);
      return level === 'TITLE' || level === 'CHAPTER';
    },
    exclude: (card) => levelOf(card) === 'CALLOUT' || levelOf(card) === 'TITLE',
    rank: (card) => RANK[levelOf(card)],
    side: (card) => card.box.x + card.box.w / 2 - spineX,
  });

  const nodes: CompleteNode[] = graph.nodes.map((node) => {
    const level = levelOf(node.card);
    const label = labelOf(node.card, level);

    return {
      index: node.index,
      level,
      label,
      sectionCode: sectionCodeOf(label),
      chapterNumber: chapterNumberOf(node.card, level),
      marks: marksOf(node.card, level),
      side: node.card.box.x + node.card.box.w / 2 < spineX ? 'L' : 'R',
      accent: node.card.style.borderColor,
      box: node.card.box,
      parent: node.parent,
      children: node.children,
      via: node.via,
      lines: node.card.lines,
    };
  });

  const counts = {TITLE: 0, CHAPTER: 0, SECTION: 0, GROUP: 0, LEAF: 0, CALLOUT: 0};
  for (const card of snapshot.cards) counts[levelOf(card)] += 1;

  return {
    spineX,
    nodes,
    counts,
    orphans: graph.orphans,
    byConnector: graph.byConnector,
    bySpan: graph.bySpan,
  };
}

/**
 * Where the spine runs.
 *
 * The chapter cards sit on it, so their centre is the answer. Falling back
 * to the page's middle would be wrong on a poster whose sides are uneven.
 */
function findSpine(snapshot: PosterSnapshot): number {
  const chapters = snapshot.cards.filter((card) => levelOf(card) === 'CHAPTER');
  if (chapters.length === 0) return snapshot.width / 2;

  const centres = chapters.map((card) => card.box.x + card.box.w / 2).sort((a, b) => a - b);
  return centres[Math.floor(centres.length / 2)]!;
}

/**
 * The printed label.
 *
 * Chapter cards carry three lines — "Chapter 1", "20 marks", the name — and
 * the name is the label; the rest is read out separately.
 */
function labelOf(card: PosterCard, level: CompleteLevel): string {
  if (level !== 'CHAPTER') return card.lines[0] ?? card.text;

  const name = card.lines.find(
    (line) => !/^chapter\s*\d+/i.test(line) && !/\d+\s*marks?/i.test(line),
  );
  return name ?? card.lines[0] ?? card.text;
}

function sectionCodeOf(label: string): string | null {
  // "1.2", and ranges the posters print as "1.5–1.7" or "5.1-5.3".
  const match = label.match(/^(\d+\.\d+(?:\s*[–—-]\s*\d+\.\d+)?)/);
  return match ? match[1]!.replace(/\s+/g, '') : null;
}

function chapterNumberOf(card: PosterCard, level: CompleteLevel): number | null {
  if (level !== 'CHAPTER') return null;
  const match = card.text.match(/chapter\s*(\d+)/i);
  return match ? Number(match[1]) : null;
}

function marksOf(card: PosterCard, level: CompleteLevel): number | null {
  if (level !== 'CHAPTER') return null;
  const match = card.text.match(/(\d+)\s*marks?/i);
  return match ? Number(match[1]) : null;
}

/** Everything under a node, in reading order. Used by the key builder. */
export function descendants(result: CompleteResult, index: number): CompleteNode[] {
  const byIndex = new Map(result.nodes.map((node) => [node.index, node]));
  const out: CompleteNode[] = [];

  const walk = (current: number) => {
    const node = byIndex.get(current);
    if (!node) return;
    for (const child of node.children) {
      const childNode = byIndex.get(child);
      if (!childNode) continue;
      out.push(childNode);
      walk(child);
    }
  };

  walk(index);
  return out;
}
