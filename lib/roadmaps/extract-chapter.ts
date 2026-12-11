import {buildGraph} from './graph';
import {
  parseDeclaredCounts,
  type Box,
  type DeclaredCounts,
  type PosterCard,
  type PosterSnapshot,
} from './types';

/**
 * A one-shot chapter poster.
 *
 * Levels are drawn consistently, as on the complete poster, and the counts
 * come out matching the header the poster prints about itself:
 *
 * | level    | radius | border | width | chapter 1 |
 * | -------- | ------ | ------ | ----- | --------- |
 * | section  | 14     | 2      | 220   | 9         |
 * | topic    | 12     | 1–2    | 276   | 37        |
 * | sub-node | 10     | 1      | 227   | 96        |
 *
 * "9 branches · 37 topics · 96 sub-nodes" — which is the poster checking our
 * work, and the reason `declaredCounts` is kept.
 *
 * Callouts are NOT read from the pill labels scattered over the poster, even
 * though those exist. A pill carries the word "Exam tip" and nothing else;
 * the tip itself is one of the lines of the card the pill sits on. So the
 * card's own lines are split on the callout vocabulary, which keeps each tip
 * attached to the node it was written for.
 */

export type ChapterLevel = 'SECTION' | 'TOPIC' | 'SUBNODE';
export type RegionKind = 'COMPARE_TABLE' | 'DIAGRAM' | 'HEADER' | 'CREDITS';

export type CalloutKind =
  'EXAM_TIP' | 'MEMORY_TRICK' | 'REAL_WORLD' | 'FROM_BOOK' | 'ADVANTAGE' | 'LIMITATION';

export interface ChapterCallout {
  kind: CalloutKind;
  text: string;
  /** The node it was printed on. */
  nodeIndex: number;
  box: Box;
}

export interface ChapterRegion {
  kind: RegionKind;
  label: string;
  box: Box;
}

export interface ChapterNode {
  index: number;
  level: ChapterLevel;
  label: string;
  sectionCode: string | null;
  /** The explanatory line under the title, as printed. Never written by us. */
  summary: string | null;
  /** Everything else on the card: examples, code, values. */
  body: string[];
  box: Box;
  accent: string;
  parent: number | null;
  children: number[];
  via: 'connector' | 'span' | 'root' | 'none';
}

export interface ChapterResult {
  nodes: ChapterNode[];
  callouts: ChapterCallout[];
  regions: ChapterRegion[];
  declaredCounts: DeclaredCounts | null;
  foundCounts: {branches: number; topics: number; subNodes: number};
  /** True when the poster's own header agrees with what we found. */
  countsAgree: boolean;
  orphans: number[];
}

const RANK: Record<ChapterLevel, number> = {SECTION: 0, TOPIC: 1, SUBNODE: 2};

/**
 * The words the posters use to open a callout. Matched on a whole line, so
 * a sentence that merely mentions an exam tip is not mistaken for one.
 */
const CALLOUT_LABELS: readonly {pattern: RegExp; kind: CalloutKind}[] = [
  {pattern: /^exam tip$/i, kind: 'EXAM_TIP'},
  {pattern: /^memory trick$/i, kind: 'MEMORY_TRICK'},
  {pattern: /^real-?world example$/i, kind: 'REAL_WORLD'},
  {pattern: /^from the book$/i, kind: 'FROM_BOOK'},
  {pattern: /^[+]\s*advantage$/i, kind: 'ADVANTAGE'},
  {pattern: /^[−–-]\s*limitation$/i, kind: 'LIMITATION'},
];

/** A pill: fully rounded, carrying only a label. Not a node. */
function isPill(card: PosterCard): boolean {
  return card.style.radius > 100;
}

export function levelOf(card: PosterCard): ChapterLevel | null {
  if (isPill(card)) return null;

  const {radius, borderWidth} = card.style;
  const width = card.box.w;

  // A comparison table is drawn like a section but twice as wide with a
  // heavier border; checking width keeps it out of the tree.
  if (radius >= 13 && borderWidth >= 4) return null;
  if (radius >= 15) return null;

  if (radius >= 13 && width >= 180 && width <= 260) return 'SECTION';
  if (radius >= 11 && width >= 250 && width <= 320) return 'TOPIC';
  if (radius >= 9 && radius < 11 && width >= 200 && width <= 260) return 'SUBNODE';

  return null;
}

export function extractChapter(snapshot: PosterSnapshot): ChapterResult {
  const graph = buildGraph(snapshot, {
    isRoot: (card) => levelOf(card) === 'SECTION',
    exclude: (card) => levelOf(card) === null,
    rank: (card) => RANK[levelOf(card)!] ?? 99,
    // One column order rather than two sides: a chapter poster runs
    // section → topic → sub-node outward from the middle, on both hands, so
    // the rank already carries the direction.
    side: (card) => card.box.x + card.box.w / 2,
  });

  const nodes: ChapterNode[] = [];
  const callouts: ChapterCallout[] = [];

  for (const node of graph.nodes) {
    const level = levelOf(node.card)!;
    const {label, sectionCode, summary, body, found} = readCard(node.card, level);

    nodes.push({
      index: node.index,
      level,
      label,
      sectionCode,
      summary,
      body,
      box: node.card.box,
      accent: node.card.style.borderColor,
      parent: node.parent,
      children: node.children,
      via: node.via,
    });

    for (const callout of found) {
      callouts.push({...callout, nodeIndex: node.index, box: node.card.box});
    }
  }

  const counted = (level: ChapterLevel) => nodes.filter((node) => node.level === level).length;
  const foundCounts = {
    branches: counted('SECTION'),
    topics: counted('TOPIC'),
    subNodes: counted('SUBNODE'),
  };

  const declaredCounts = parseDeclaredCounts(snapshot.header);

  return {
    nodes,
    callouts,
    regions: findRegions(snapshot),
    declaredCounts,
    foundCounts,
    countsAgree:
      declaredCounts === null ||
      (declaredCounts.branches === foundCounts.branches &&
        declaredCounts.topics === foundCounts.topics &&
        declaredCounts.subNodes === foundCounts.subNodes),
    orphans: graph.orphans,
  };
}

/**
 * Splits a card's printed lines into its title, its summary, its body and
 * its callouts.
 *
 * A section card reads `[code, name, summary, "Exam tip", the tip…]`; a
 * topic reads `[name, summary, …]`. Everything after a callout label belongs
 * to that callout until the next one.
 */
function readCard(
  card: PosterCard,
  level: ChapterLevel,
): {
  label: string;
  sectionCode: string | null;
  summary: string | null;
  body: string[];
  found: {kind: CalloutKind; text: string}[];
} {
  const lines = [...card.lines];

  let sectionCode: string | null = null;
  if (level === 'SECTION' && lines.length > 0 && /^\d+\.\d+/.test(lines[0]!)) {
    sectionCode = lines.shift()!.replace(/\s+/g, '');
  }

  // An advantage or limitation is a sub-node that opens with its own pill
  // word — ["+ Advantage", "Built-in validation", "required, pattern…"] —
  // and the poster counts it among the sub-nodes, so it stays a node. Taking
  // the pill word as the label would leave a dozen cards all called
  // "+ Advantage"; the real title is the line after it.
  const leading =
    lines.length > 0 ? CALLOUT_LABELS.find((entry) => entry.pattern.test(lines[0]!)) : undefined;
  const leadingKind = leading?.kind ?? null;
  if (leading) lines.shift();

  const label = lines.shift() ?? card.text;

  const body: string[] = [];
  const found: {kind: CalloutKind; text: string}[] = [];
  let current: {kind: CalloutKind; parts: string[]} | null = null;

  for (const line of lines) {
    const match = CALLOUT_LABELS.find((entry) => entry.pattern.test(line));
    if (match) {
      if (current) found.push({kind: current.kind, text: current.parts.join(' ')});
      current = {kind: match.kind, parts: []};
      continue;
    }
    if (current) current.parts.push(line);
    else body.push(line);
  }
  if (current) found.push({kind: current.kind, text: current.parts.join(' ')});

  // The card's own kind, when it had one, carries the rest of the card.
  if (leadingKind) {
    found.unshift({kind: leadingKind, text: [label, ...body].join(' — ')});
  }

  return {
    label,
    sectionCode,
    // The first body line is the explanation the poster prints under the
    // title; the rest is example material.
    summary: body.length > 0 ? body[0]! : null,
    body: body.slice(1),
    found: found.filter((callout) => callout.text.length > 0),
  };
}

/**
 * The parts of the poster that are not nodes: comparison tables, the
 * diagrams from the book, the header bands and the credits.
 */
function findRegions(snapshot: PosterSnapshot): ChapterRegion[] {
  const regions: ChapterRegion[] = [];

  for (const card of snapshot.cards) {
    const {radius, borderWidth} = card.style;
    const width = card.box.w;

    // "Disabled vs Readonly vs Required" and friends: section-shaped but
    // twice as wide with a 4px border.
    if (radius >= 13 && borderWidth >= 4 && width > 400) {
      regions.push({kind: 'COMPARE_TABLE', label: card.lines[0] ?? '', box: card.box});
      continue;
    }

    // The header bands the poster opens with.
    if (radius >= 15 && width > 500) {
      regions.push({kind: 'HEADER', label: card.lines[0] ?? '', box: card.box});
    }
  }

  if (snapshot.creditsBox) {
    regions.push({
      kind: 'CREDITS',
      label: snapshot.creditsText ?? '',
      box: snapshot.creditsBox,
    });
  }

  return regions;
}
