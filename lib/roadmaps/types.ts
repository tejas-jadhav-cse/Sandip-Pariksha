/**
 * What a rendered roadmap poster looks like to the extractors.
 *
 * The posters arrive as a design-canvas HTML export: a bundle plus a script
 * that builds the page when it opens. So the structure is not in the markup
 * to be read — it is in the page the script builds, which is why there is a
 * render step at all (D-75).
 *
 * Everything below is in CSS pixels at scale 1, with the document origin at
 * the top left. One coordinate space for the structure, the tiles and the
 * hotspots, because the tiles are rendered from this same page — the PDF is
 * kept only as the archival download (R-2).
 */

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A visible card: a section, a topic, a sub-node, a callout, a table.
 *
 * What kind it is lives in `style`, not in a guess — the posters give each
 * level its own background, border width and radius, and each chapter its own
 * accent colour.
 */
export interface PosterCard {
  index: number;
  box: Box;
  style: CardStyle;
  /** `innerText`, as printed. */
  text: string;
  /** The same text split into its visual lines. */
  lines: string[];
  /** Depth in the DOM, used only to break ties between nested boxes. */
  depth: number;
}

export interface CardStyle {
  background: string;
  borderWidth: number;
  borderColor: string;
  radius: number;
  /** The whole signature, which is what identifies a level. */
  key: string;
}

/**
 * A connector between two cards.
 *
 * The posters draw them as axis-aligned SVG segments — a vertical bus with a
 * horizontal stub into each child — so an edge has exact endpoints and an
 * accent colour, and parentage is read rather than inferred. The spec's plan
 * was to sample the raster for purple pixels along a guessed line; there is
 * nothing to sample when the line is a known segment.
 */
export interface PosterEdge {
  box: Box;
  stroke: string;
  orientation: 'horizontal' | 'vertical';
}

export interface PosterTextLine {
  text: string;
  box: Box;
}

export interface PosterSnapshot {
  width: number;
  height: number;
  cards: PosterCard[];
  edges: PosterEdge[];
  lines: PosterTextLine[];
  /** "9 branches · 37 topics · 96 sub-nodes", when the poster states it. */
  header: string | null;
  /** The creators' footer. Protected everywhere (R-1). */
  creditsBox: Box | null;
  creditsText: string | null;
}

export const EMPTY_BOX: Box = {x: 0, y: 0, w: 0, h: 0};

/** Do two boxes overlap at all? Used for the credits guard (R-1). */
export function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/** Is `inner` wholly inside `outer`, allowing a little slack? */
export function contains(outer: Box, inner: Box, slack = 0): boolean {
  return (
    inner.x >= outer.x - slack &&
    inner.y >= outer.y - slack &&
    inner.x + inner.w <= outer.x + outer.w + slack &&
    inner.y + inner.h <= outer.y + outer.h + slack
  );
}

export function centre(box: Box): {x: number; y: number} {
  return {x: box.x + box.w / 2, y: box.y + box.h / 2};
}

export function area(box: Box): number {
  return Math.max(0, box.w) * Math.max(0, box.h);
}

export interface DeclaredCounts {
  branches: number;
  topics: number;
  subNodes: number;
}

/**
 * The counts a chapter poster states in its own header — "9 branches · 37
 * topics · 96 sub-nodes".
 *
 * Worth having because it is the poster checking our work: if the extractor
 * finds 36 topics where the header says 37, something was missed, and the
 * faculty review screen can say so instead of quietly publishing a hole.
 */
export function parseDeclaredCounts(header: string | null): DeclaredCounts | null {
  if (!header) return null;

  const match = header.match(
    /(\d+)\s*branch(?:es)?\s*[·•.|-]\s*(\d+)\s*topics?\s*[·•.|-]\s*(\d+)\s*sub-?nodes?/i,
  );
  if (!match) return null;

  return {
    branches: Number(match[1]),
    topics: Number(match[2]),
    subNodes: Number(match[3]),
  };
}
