/**
 * Where every node of the complete map is drawn (M10A §7.1).
 *
 * The poster is a picture; this is the same tree drawn natively, so that a
 * node can be a real button a keyboard reaches and a screen reader announces.
 * It therefore has to decide positions itself — and it does so from the tree,
 * not from the poster's own y values, because the poster's spacing is set by
 * how much text each card happens to hold and two cards that look fine in
 * print collide the moment the labels wrap differently on a 1366px laptop.
 *
 * What the poster does decide is **order**: which side of the spine a section
 * sits on and what comes above what. That is kept exactly. Everything else is
 * packed.
 *
 * Pure and deterministic: the same nodes always give the same picture, which
 * is what lets it be unit-tested and what stops a node jumping to a different
 * place between two renders of the same page.
 */

export type LayoutLevel = 'CHAPTER' | 'SECTION' | 'GROUP' | 'LEAF';

export interface LayoutNode {
  key: string;
  parentKey: string | null;
  level: LayoutLevel;
  /** As printed, including the section code where there is one. */
  label: string;
  side: 'L' | 'R' | null;
  order: number;
}

export interface PlacedNode {
  key: string;
  level: LayoutLevel;
  side: 'L' | 'R' | null;
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
  /** The label already broken into the lines it is drawn on. */
  lines: string[];
}

export interface PlacedEdge {
  from: string;
  to: string;
  /** An SVG cubic, ready for a `<path d>`. */
  path: string;
}

export interface Layout {
  width: number;
  height: number;
  /** The centre line the chapters sit on. */
  spineX: number;
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  /** Each chapter's band, for the chapter strip to scroll to. */
  bands: {key: string; top: number; height: number}[];
}

/** Column widths, from the spec (§7.1). The chapter card is ours. */
const WIDTH: Record<LayoutLevel, number> = {
  CHAPTER: 200,
  SECTION: 122,
  GROUP: 122,
  LEAF: 100,
};

const GAP_X = 34;
const GAP_Y = 8;
/** Air between one chapter's band and the next, so the spine reads as a list. */
const BAND_GAP = 56;
const LINE_HEIGHT = 15;
const PAD_Y = 6;
const PAD_X = 8;
const MIN_HEIGHT = 28;
/** Average glyph width at the 12px body size; only ever used to count lines. */
const CHAR_WIDTH = 6.1;
const MARGIN = 24;

/**
 * Greedy word wrap.
 *
 * Measured in characters rather than pixels on purpose: this runs on the
 * server, where there is no text metric to ask, and a layout that depended on
 * one would move every time a font loaded late.
 */
export function wrapLabel(text: string, width: number): string[] {
  const max = Math.max(4, Math.floor((width - PAD_X * 2) / CHAR_WIDTH));
  const lines: string[] = [];
  let line = '';

  // A hyphen or a slash is a place a reader already expects a break, so a
  // long word is offered at those points first: "datetime-local" becomes
  // "datetime-" and "local", not a cut at whatever character falls off the
  // edge. `glue` says the piece follows the one before with no space.
  const pieces: {text: string; glue: boolean}[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const parts = word.length > max ? word.split(/(?<=[-/])/) : [word];
    parts.forEach((part, index) => pieces.push({text: part, glue: index > 0}));
  }

  for (const piece of pieces) {
    const joined = line.length === 0 ? piece.text : `${line}${piece.glue ? '' : ' '}${piece.text}`;

    if (line.length === 0 || joined.length <= max) {
      line = joined;
    } else {
      lines.push(line);
      line = piece.text;
    }

    // A piece with nowhere to break — one very long word — is cut rather
    // than allowed to run out of its card.
    while (line.length > max) {
      lines.push(line.slice(0, max));
      line = line.slice(max);
    }
  }

  if (line) lines.push(line);
  return lines.length > 0 ? lines : [''];
}

function heightOf(lines: readonly string[]): number {
  return Math.max(MIN_HEIGHT, PAD_Y * 2 + lines.length * LINE_HEIGHT);
}

/** The distance from the spine's centre to the inner edge of a column. */
function offsetOf(depth: number): number {
  let offset = WIDTH.CHAPTER / 2;
  const columns: LayoutLevel[] = ['SECTION', 'GROUP', 'LEAF'];
  for (let step = 0; step < depth; step += 1) {
    offset += GAP_X;
    if (step < depth - 1) offset += WIDTH[columns[Math.min(step, 2)]!];
  }
  return offset;
}

interface Work {
  node: LayoutNode;
  children: Work[];
  depth: number;
  side: 'L' | 'R';
  lines: string[];
  w: number;
  h: number;
  /** Height of this node's whole subtree once packed. */
  span: number;
  y: number;
}

/**
 * Lays the tree out.
 *
 * Children are stacked in the poster's own order and the parent is centred
 * against them, which is the shape a mind map has and the one a reader
 * already knows how to follow.
 */
export function layoutComplete(nodes: readonly LayoutNode[]): Layout {
  const byKey = new Map(nodes.map((node) => [node.key, node]));
  const childrenOf = new Map<string, LayoutNode[]>();
  const roots: LayoutNode[] = [];

  for (const node of [...nodes].sort((a, b) => a.order - b.order)) {
    if (node.parentKey && byKey.has(node.parentKey)) {
      const list = childrenOf.get(node.parentKey) ?? [];
      list.push(node);
      childrenOf.set(node.parentKey, list);
    } else {
      roots.push(node);
    }
  }

  const build = (node: LayoutNode, depth: number, side: 'L' | 'R'): Work => {
    const own = node.side === 'L' || node.side === 'R' ? node.side : side;
    const w = WIDTH[node.level];
    const lines = wrapLabel(node.label, w);
    const children = (childrenOf.get(node.key) ?? []).map((child) => build(child, depth + 1, own));
    const h = heightOf(lines);
    const stacked =
      children.length === 0
        ? 0
        : children.reduce((total, child) => total + child.span, 0) + GAP_Y * (children.length - 1);

    return {node, children, depth, side: own, lines, w, h, span: Math.max(h, stacked), y: 0};
  };

  const place = (work: Work, top: number): void => {
    if (work.children.length === 0) {
      work.y = top;
      return;
    }

    const stacked =
      work.children.reduce((total, child) => total + child.span, 0) +
      GAP_Y * (work.children.length - 1);

    let cursor = top + (work.span - stacked) / 2;
    for (const child of work.children) {
      place(child, cursor);
      cursor += child.span + GAP_Y;
    }

    const first = work.children[0]!;
    const last = work.children[work.children.length - 1]!;
    const centre = (first.y + first.h / 2 + (last.y + last.h / 2)) / 2;
    work.y = clamp(centre - work.h / 2, top, top + work.span - work.h);
  };

  const placed: PlacedNode[] = [];
  const edges: PlacedEdge[] = [];
  const bands: Layout['bands'] = [];

  // Chapters hang off the spine, with their sections split to whichever side
  // the poster put them on. The band is as tall as the taller of the two.
  let bandTop = MARGIN;

  for (const root of roots) {
    const chapter = build(root, 0, 'R');
    const left = chapter.children.filter((child) => child.side === 'L');
    const right = chapter.children.filter((child) => child.side !== 'L');

    const stackHeight = (stack: Work[]) =>
      stack.length === 0
        ? 0
        : stack.reduce((total, child) => total + child.span, 0) + GAP_Y * (stack.length - 1);

    const height = Math.max(chapter.h, stackHeight(left), stackHeight(right));

    for (const stack of [left, right]) {
      let cursor = bandTop + (height - stackHeight(stack)) / 2;
      for (const child of stack) {
        place(child, cursor);
        cursor += child.span + GAP_Y;
      }
    }

    chapter.y = bandTop + (height - chapter.h) / 2;
    bands.push({key: chapter.node.key, top: bandTop, height});
    bandTop += height + BAND_GAP;

    collect(chapter, placed, edges);
  }

  const height = Math.max(bandTop - BAND_GAP + MARGIN, MARGIN * 2);
  const minX = placed.reduce((lowest, node) => Math.min(lowest, node.x), 0);
  const shift = MARGIN - minX;

  for (const node of placed) node.x += shift;
  const width = placed.reduce((widest, node) => Math.max(widest, node.x + node.w), 0) + MARGIN;

  // Edges are drawn after the shift so both ends move together.
  const positions = new Map(placed.map((node) => [node.key, node]));
  for (const edge of edges) {
    const from = positions.get(edge.from)!;
    const to = positions.get(edge.to)!;
    edge.path = curve(from, to);
  }

  return {width, height, spineX: shift, nodes: placed, edges, bands};
}

function collect(work: Work, nodes: PlacedNode[], edges: PlacedEdge[]): void {
  const offset = offsetOf(work.depth);
  const x = work.depth === 0 ? -work.w / 2 : work.side === 'L' ? -(offset + work.w) : offset;

  nodes.push({
    key: work.node.key,
    level: work.node.level,
    side: work.depth === 0 ? null : work.side,
    x,
    y: work.y,
    w: work.w,
    h: work.h,
    depth: work.depth,
    lines: work.lines,
  });

  for (const child of work.children) {
    edges.push({from: work.node.key, to: child.node.key, path: ''});
    collect(child, nodes, edges);
  }
}

/** A cubic from the parent's side edge to the child's, flat at both ends. */
function curve(from: PlacedNode, to: PlacedNode): string {
  const goingLeft = to.x + to.w <= from.x + from.w / 2;
  const startX = goingLeft ? from.x : from.x + from.w;
  const endX = goingLeft ? to.x + to.w : to.x;
  const startY = from.y + from.h / 2;
  const endY = to.y + to.h / 2;
  const reach = (endX - startX) / 2;

  return `M ${round(startX)} ${round(startY)} C ${round(startX + reach)} ${round(startY)}, ${round(endX - reach)} ${round(endY)}, ${round(endX)} ${round(endY)}`;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high));
}
