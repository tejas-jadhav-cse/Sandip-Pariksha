import type {Box, PosterCard, PosterEdge, PosterSnapshot} from './types';

/**
 * Turning a poster's cards and connectors into a tree (D-75).
 *
 * The posters draw every parent-child relationship as an elbow: one stub out
 * of the parent into a vertical bus, then one stub out of the bus into each
 * child. Chapter 1 of the complete poster is exactly that — a stub at
 * x=1181, a bus at x=1206 running y=646→1954, and four stubs landing on the
 * centres of sections 1.2, 1.3, 1.9 and 1.11.
 *
 * So parentage is reconstructed from geometry that is *stated*: known
 * segment endpoints touching known card edges, within a few pixels. The
 * brief's fallback — nearest-parent-by-vertical-span — is kept for nodes no
 * bus explains, because a poster may always draw one differently, but on
 * these fixtures it is barely needed.
 *
 * Pure. Everything it reads comes from the snapshot.
 */

/** How close an endpoint must be to a card edge or a bus to count as touching. */
const TOUCH = 6;

/** How close a stub's y must be to a card's vertical centre. */
const ALIGN = 10;

export interface GraphNode {
  /** Index into `snapshot.cards`. */
  index: number;
  card: PosterCard;
  parent: number | null;
  children: number[];
  /** How the parent was decided — worth surfacing in faculty review. */
  via: 'connector' | 'span' | 'root' | 'none';
}

export interface GraphResult {
  nodes: GraphNode[];
  /** Nodes with no parent that are not roots: what review must look at. */
  orphans: number[];
  /** How many parents came from a real connector rather than a guess. */
  byConnector: number;
  bySpan: number;
}

export interface GraphOptions {
  /** Cards that may never have a parent (the chapters, the poster title). */
  isRoot: (card: PosterCard) => boolean;
  /** Cards to leave out of the tree entirely (callouts, tables, credits). */
  exclude?: (card: PosterCard) => boolean;
  /**
   * Rank of a card's level, smaller being nearer the root. A parent must
   * rank strictly below its child, which is what stops a leaf adopting its
   * sibling when two buses overlap.
   */
  rank: (card: PosterCard) => number;
  /**
   * Signed distance from the spine: negative on the left, positive on the
   * right, growing outward. The fallback uses it to keep a left-hand leaf
   * from being adopted by a right-hand group.
   */
  side: (card: PosterCard) => number;
}

interface Bus {
  x: number;
  top: number;
  bottom: number;
  stroke: string;
}

export function buildGraph(snapshot: PosterSnapshot, options: GraphOptions): GraphResult {
  const included = snapshot.cards.filter((card) => !options.exclude?.(card));

  const nodes: GraphNode[] = included.map((card) => ({
    index: card.index,
    card,
    parent: null,
    children: [],
    via: 'none',
  }));
  const byIndex = new Map(nodes.map((node) => [node.index, node]));

  for (const node of nodes) {
    if (options.isRoot(node.card)) node.via = 'root';
  }

  // --- Connectors ---------------------------------------------------------
  const buses = verticalBuses(snapshot.edges);
  const stubs = snapshot.edges.filter((edge) => edge.orientation === 'horizontal');

  for (const bus of buses) {
    // Stubs that touch this bus — on its x AND within its span. The span is
    // not optional: every chapter's bus on the right-hand side sits at the
    // same x, so without it each one claims all the others' children and the
    // whole poster collapses under chapter 1.
    const touching = stubs.filter((stub) => {
      const onX = near(stub.box.x, bus.x) || near(stub.box.x + stub.box.w, bus.x);
      if (!onX) return false;
      const y = stub.box.y + stub.box.h / 2;
      return y >= bus.top - TOUCH && y <= bus.bottom + TOUCH;
    });
    if (touching.length === 0) continue;

    // The parent's stub is the one whose far end is NOT on the bus and whose
    // card outranks the others. Children hang off the rest.
    const candidates = touching
      .map((stub) => ({stub, card: cardAtStub(stub, bus, nodes, options)}))
      .filter((entry): entry is {stub: PosterEdge; card: GraphNode} => entry.card !== null);

    if (candidates.length < 2) continue;

    const ranked = [...candidates].sort(
      (a, b) => options.rank(a.card.card) - options.rank(b.card.card),
    );
    const parent = ranked[0]!;

    for (const child of ranked.slice(1)) {
      if (child.card.index === parent.card.index) continue;
      if (options.rank(child.card.card) <= options.rank(parent.card.card)) continue;
      if (child.card.parent !== null) continue;
      if (options.isRoot(child.card.card)) continue;

      child.card.parent = parent.card.index;
      child.card.via = 'connector';
    }
  }

  // --- Fallback: nearest parent one rank up whose span contains this node --
  //
  // Used only where no bus explained a node. The brief's method, kept
  // because a future poster may draw a relationship some other way.
  const roots = nodes.filter((node) => node.via === 'root');
  for (const node of nodes) {
    if (node.parent !== null || node.via === 'root') continue;

    const parent = nearestAbove(node, nodes, options);
    if (parent) {
      node.parent = parent.index;
      node.via = 'span';
    }
  }

  for (const node of nodes) {
    if (node.parent === null) continue;
    byIndex.get(node.parent)?.children.push(node.index);
  }

  // Children in reading order: top to bottom, then left to right.
  for (const node of nodes) {
    node.children.sort((a, b) => {
      const left = byIndex.get(a)!.card.box;
      const right = byIndex.get(b)!.card.box;
      return left.y - right.y || left.x - right.x;
    });
  }

  void roots;

  return {
    nodes,
    orphans: nodes
      .filter((node) => node.parent === null && node.via !== 'root')
      .map((node) => node.index),
    byConnector: nodes.filter((node) => node.via === 'connector').length,
    bySpan: nodes.filter((node) => node.via === 'span').length,
  };
}

/** Merges the vertical segments into the buses they make up. */
function verticalBuses(edges: readonly PosterEdge[]): Bus[] {
  return edges
    .filter((edge) => edge.orientation === 'vertical' && edge.box.h >= 8)
    .map((edge) => ({
      x: edge.box.x,
      top: edge.box.y,
      bottom: edge.box.y + edge.box.h,
      stroke: edge.stroke,
    }));
}

/**
 * The card a stub runs to, given which end of it sits on the bus.
 *
 * A stub leaving the bus to the right ends on a card's LEFT edge; one
 * leaving to the left ends on a card's RIGHT edge. The stub's y must also
 * line up with the card's centre, which is what stops it picking the card
 * above or below when two sit close together.
 */
function cardAtStub(
  stub: PosterEdge,
  bus: Bus,
  nodes: readonly GraphNode[],
  options: GraphOptions,
): GraphNode | null {
  const onLeft = near(stub.box.x + stub.box.w, bus.x);
  const farX = onLeft ? stub.box.x : stub.box.x + stub.box.w;
  const y = stub.box.y + stub.box.h / 2;

  let best: GraphNode | null = null;
  let bestGap = Infinity;

  for (const node of nodes) {
    if (options.exclude?.(node.card)) continue;

    const box = node.card.box;
    const edgeX = onLeft ? box.x + box.w : box.x;
    const gap = Math.abs(edgeX - farX);
    if (gap > TOUCH) continue;

    const centreY = box.y + box.h / 2;
    if (Math.abs(centreY - y) > Math.max(ALIGN, box.h / 2 + 2)) continue;

    if (gap < bestGap) {
      best = node;
      bestGap = gap;
    }
  }

  return best;
}

/**
 * The nearest card one rank up whose vertical span contains this one.
 *
 * Only reached for nodes no connector explained.
 */
function nearestAbove(
  node: GraphNode,
  nodes: readonly GraphNode[],
  options: GraphOptions,
): GraphNode | null {
  const rank = options.rank(node.card);
  const centreY = node.card.box.y + node.card.box.h / 2;

  let best: GraphNode | null = null;
  let bestDistance = Infinity;

  for (const candidate of nodes) {
    if (candidate.index === node.index) continue;
    if (options.rank(candidate.card) !== rank - 1) continue;
    // Same side of the spine: a left-hand leaf never belongs to a
    // right-hand group, however close it looks vertically. The parent also
    // has to sit nearer the spine than its child.
    const candidateSide = options.side(candidate.card);
    const nodeSide = options.side(node.card);
    if (Math.sign(candidateSide) !== Math.sign(nodeSide)) continue;
    if (Math.abs(candidateSide) >= Math.abs(nodeSide)) continue;

    const distance = Math.abs(candidate.card.box.y + candidate.card.box.h / 2 - centreY);
    if (distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }

  return best;
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= TOUCH;
}

/** Reading order down the poster, used for ordering siblings and keys. */
export function readingOrder(a: Box, b: Box): number {
  return a.y - b.y || a.x - b.x;
}
