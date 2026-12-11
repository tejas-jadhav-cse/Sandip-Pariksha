import type {Page} from 'playwright';
import {
  CALLOUT_LABELS,
  CONCEPT_SHAPE,
  CREDITS_BAND,
  CREDIT_PATTERNS,
  EXCLUDED_REGIONS,
  HEADER_PATTERNS,
  SECTION_CODE,
  TAIL_REGIONS,
} from './outline-config';

/**
 * Reading a concept list out of a rendered roadmap (M10A §4).
 *
 * The posters are Claude Design exports, and that turns out to be the whole
 * story. Every card on the canvas is an absolutely-positioned `div`, and the
 * **type** of a card is written in how it is drawn: the size and weight of
 * its title, and whether its background is plain or one of the branch
 * colours. Chapter 1's cards group as 9 tinted titles at 17px bold, 37 plain
 * ones at the same size and 96 at 15px bold — which is exactly the
 * "9 branches · 37 topics · 96 sub-nodes" the poster prints about itself.
 *
 * So the levels are **detected**, not guessed at: group the cards by how they
 * are drawn, and where a poster declares its own counts, keep the grouping
 * that matches them. A poster with no header — the complete-syllabus map —
 * uses the same method without the confirmation.
 *
 * Nothing here is tuned to one file. Every result records which method
 * produced it and which signatures it chose, so a poster drawn differently
 * says so rather than quietly coming out wrong.
 */

export interface OutlineItem {
  id: string;
  label: string;
  level: number;
  x: number;
  y: number;
  w: number;
  h: number;
  children: OutlineItem[];
}

export interface SearchLine {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The nearest list item, so a hit can say where it is. */
  outlineId: string | null;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface OutlineResult {
  width: number;
  height: number;
  outline: OutlineItem[];
  searchText: SearchLine[];
  /**
   * Every card the poster draws, concept or not.
   *
   * Printing needs these: a page may only be cut where no card crosses the
   * line, and a callout or a comparison table counts for that just as much as
   * a topic does.
   */
  boxes: Box[];
  /**
   * The creators' footer. Nothing may ever cover it, and every printed page
   * carries it (R-1).
   */
  creditsBox: Box | null;
  diagnostics: {
    method: 'declared-counts' | 'card-signatures';
    /** What the poster claims about itself, if it says. */
    declared: {branches: number; topics: number; subNodes: number} | null;
    /** The card signatures chosen as levels, shallowest first. */
    levels: {signature: string; count: number; samples: string[]}[];
    cards: number;
    kept: number;
    /**
     * Every text-bearing card that ended in no level and was not excluded by
     * a rule — grouped by how it is drawn.
     *
     * This is the list that says whether the level rules actually cover the
     * poster. A card type sitting here in any number is a type we have not
     * accounted for, and the owner's syllabus would be missing it.
     */
    unlevelled: {signature: string; count: number; samples: string[]}[];
    dropped: {reason: string; samples: string[]}[];
  };
}

interface PageConfig {
  calloutLabels: string[];
  excludedRegions: string[];
  tailRegions: string[];
  creditPatterns: string[];
  creditsBand: number;
  headerPatterns: string[];
  maxWords: number;
  maxChars: number;
  minChars: number;
}

function pageConfig(): PageConfig {
  return {
    calloutLabels: [...CALLOUT_LABELS],
    excludedRegions: [...EXCLUDED_REGIONS],
    tailRegions: [...TAIL_REGIONS],
    creditPatterns: CREDIT_PATTERNS.map((pattern) => pattern.source),
    creditsBand: CREDITS_BAND,
    headerPatterns: HEADER_PATTERNS.map((pattern) => pattern.source),
    maxWords: CONCEPT_SHAPE.maxWords,
    maxChars: CONCEPT_SHAPE.maxChars,
    minChars: CONCEPT_SHAPE.minChars,
  };
}

/**
 * Waits for the page to have finished drawing itself.
 *
 * The exports paint a "Loading…" screen and build the canvas from a bundled
 * manifest, so `networkidle` means nothing here — the work happens after it.
 */
export async function waitForPoster(page: Page, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const loading = await page.evaluate(() =>
      /loading/i.test(document.body.innerText.slice(0, 200)),
    );
    if (!loading) break;
    await page.waitForTimeout(400);
  }
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(600);
}

export async function readOutline(page: Page): Promise<OutlineResult> {
  // A self-invoking expression with the config baked in: the bundler wraps
  // named functions in a `__name` helper that exists in our module and not in
  // the page, and a string expression is the one form Playwright evaluates
  // verbatim.
  const source = `(() => {
    const __name = (fn) => fn;
    const config = ${JSON.stringify(pageConfig())};
    return (${inPage.toString()})(config);
  })()`;
  return (await page.evaluate(source)) as OutlineResult;
}

/** The section code a label carries, if any. */
export function sectionCodeOf(label: string): string | null {
  const match = SECTION_CODE.exec(label);
  return match ? (match[0] ?? null) : null;
}

function inPage(config: PageConfig): OutlineResult {
  const credits = config.creditPatterns.map((source) => new RegExp(source, 'i'));
  const headers = config.headerPatterns.map((source) => new RegExp(source, 'i'));

  const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
  const lower = (text: string) =>
    tidy(text)
      .toLowerCase()
      .replace(/[:：]\s*$/, '');

  const isCredit = (text: string) => credits.some((pattern) => pattern.test(text));
  const isPosterHeader = (text: string) => headers.some((pattern) => pattern.test(text));
  const isCalloutLabel = (text: string) =>
    config.calloutLabels.includes(lower(text).replace(/^[+−–-]\s*/, ''));
  const matchesAny = (text: string, labels: string[]) =>
    labels.some((label) => lower(text) === label || lower(text).startsWith(label + ' '));

  const dropped: Record<string, string[]> = {};
  const drop = (reason: string, text: string) => {
    const bucket = (dropped[reason] ??= []);
    if (bucket.length < 16) bucket.push(text);
  };

  // --- the canvas and its cards -------------------------------------------
  let canvas: Element | null = null;
  let most = 0;
  for (const element of document.querySelectorAll('div')) {
    let placed = 0;
    for (const child of Array.from(element.children)) {
      if (getComputedStyle(child).position === 'absolute') placed += 1;
    }
    if (placed > most) {
      most = placed;
      canvas = element;
    }
  }

  interface Card {
    title: string;
    size: number;
    weight: number;
    plain: boolean;
    /** The card's own tint. A branch and its sub-nodes share one. */
    tint: string;
    x: number;
    y: number;
    w: number;
    h: number;
  }

  const cards: Card[] = [];
  const allLines: SearchLine[] = [];

  for (const element of canvas ? Array.from(canvas.children) : []) {
    if (getComputedStyle(element).position !== 'absolute') continue;

    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;

    let title: {text: string; size: number; weight: number} | null = null;

    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const text = tidy(node.textContent ?? '');
      if (!text) continue;
      const parent = node.parentElement;
      if (!parent) continue;

      const style = getComputedStyle(parent);
      if (style.visibility === 'hidden' || style.display === 'none') continue;

      const box = parent.getBoundingClientRect();
      // Search sees everything printed, including examples and tips — a word
      // that appears only in an example should still find its spot (§4).
      allLines.push({
        text,
        x: Math.round(box.x + window.scrollX),
        y: Math.round(box.y + window.scrollY),
        w: Math.round(box.width),
        h: Math.round(box.height),
        outlineId: null,
      });

      const size = Math.round(parseFloat(style.fontSize));
      const weight = Number(style.fontWeight) || 400;
      // The biggest, boldest thing in a card is what the card is called —
      // unless it is a symbol. Chapter 5 draws PHP's "." concatenation
      // operator larger than the heading above it, and taking that as the
      // card's name cost the poster a topic and left a card titled "." in
      // the unlevelled list.
      const isSymbol = text.length < 2 || !/[\p{L}\p{N}]/u.test(text);
      if (isSymbol) continue;
      if (!title || size > title.size || (size === title.size && weight > title.weight)) {
        title = {text, size, weight};
      }
    }

    if (!title) continue;

    const background = getComputedStyle(element).backgroundColor;
    cards.push({
      title: title.text,
      size: title.size,
      weight: title.weight,
      tint: background,
      // A branch is tinted; what hangs off it is plain.
      plain:
        background === 'rgb(255, 255, 255)' ||
        background === 'rgb(250, 250, 250)' ||
        background === 'rgba(0, 0, 0, 0)',
      x: Math.round(rect.x + window.scrollX),
      y: Math.round(rect.y + window.scrollY),
      w: Math.round(rect.width),
      h: Math.round(rect.height),
    });
  }

  // --- what the poster says about itself ----------------------------------
  const headerMatch = document.body.innerText.match(
    /(\d+)\s*branch(?:es)?\s*[·•|,]\s*(\d+)\s*topics?\s*[·•|,]\s*(\d+)\s*sub-?nodes?/i,
  );
  const declared = headerMatch
    ? {branches: +headerMatch[1]!, topics: +headerMatch[2]!, subNodes: +headerMatch[3]!}
    : null;

  // --- group the cards by how they are drawn ------------------------------
  const signatureOf = (card: Card) =>
    card.size + '/' + card.weight + '/' + (card.plain ? 'p' : 't');

  /**
   * Cards that are never a concept, whatever else is on the poster.
   *
   * Deliberately narrow. "Advantages" is a callout label on the complete map
   * and a **topic** on the Emerging Technologies poster, so the word alone
   * cannot decide it — what decides it is whether a whole layer of cards is
   * labelled that way, which is handled when the levels are chosen.
   */
  const isCommentary = (card: Card) =>
    isCredit(card.title) ||
    isPosterHeader(card.title) ||
    matchesAny(card.title, config.excludedRegions) ||
    // The posters mark an advantage or a limitation with a leading sign.
    /^[+−–-]\s/.test(card.title);

  let tailFromY = Infinity;
  for (const card of cards) {
    if (matchesAny(card.title, config.tailRegions) && card.y < tailFromY) tailFromY = card.y;
  }

  const groups = new Map<string, Card[]>();
  const keptForGrouping = new Set<Card>();
  for (const card of cards) {
    if (card.y >= tailFromY) {
      drop('below the comparison tables and the book diagrams', card.title);
      continue;
    }
    if (isCommentary(card)) {
      drop('a callout, a credit or the poster’s own header', card.title);
      continue;
    }
    keptForGrouping.add(card);
    groups.set(signatureOf(card), [...(groups.get(signatureOf(card)) ?? []), card]);
  }

  const ordered = [...groups.entries()].sort((a, b) => {
    const left = a[0].split('/');
    const right = b[0].split('/');
    return (
      Number(right[0]) - Number(left[0]) ||
      Number(right[1]) - Number(left[1]) ||
      // Same size and weight: the tinted card is the branch.
      (left[2] === 't' ? 0 : 1) - (right[2] === 't' ? 0 : 1)
    );
  });

  let method: OutlineResult['diagnostics']['method'] = 'card-signatures';
  let chosen = ordered;

  if (declared) {
    // Keep the signatures whose counts are the poster's own numbers.
    const wanted = [declared.branches, declared.topics, declared.subNodes];
    const matched: typeof ordered = [];
    for (const want of wanted) {
      const hit = ordered.find((entry) => entry[1].length === want && !matched.includes(entry));
      if (hit) matched.push(hit);
    }
    if (matched.length === wanted.length) {
      method = 'declared-counts';
      // Back into drawing order, so level 0 is the branch.
      chosen = matched.sort((a, b) => ordered.indexOf(a) - ordered.indexOf(b));
    }
  }

  if (method === 'card-signatures') {
    // Without a header to confirm them: a one-off signature above the body is
    // the poster's title or a marks pill, and a signature whose cards are
    // mostly callout labels is the commentary layer.
    const mostlyCallouts = (list: Card[]) =>
      list.filter((card) => isCalloutLabel(card.title)).length * 2 > list.length;
    chosen = ordered.filter((entry) => entry[1].length > 2 && !mostlyCallouts(entry[1]));
  }

  const levelOf = new Map<string, number>();
  chosen.forEach(([signature], index) => levelOf.set(signature, index));

  // --- keep the concepts ---------------------------------------------------
  interface Kept extends Card {
    id: string;
    level: number;
  }

  const kept: Kept[] = [];
  const unlevelled = new Map<string, Card[]>();
  let counter = 0;

  // Walked in **document order**, not grouped by signature: the order the
  // canvas emitted the cards in is the tree, and re-ordering here would throw
  // away the one thing that makes the nesting below trivial.
  for (const card of cards) {
    if (!keptForGrouping.has(card)) continue;

    const signature = signatureOf(card);
    const level = levelOf.get(signature);
    if (level === undefined) {
      unlevelled.set(signature, [...(unlevelled.get(signature) ?? []), card]);
      continue;
    }

    const label = card.title;
    if (label.length < config.minChars) {
      drop('too short to be a name', label);
      continue;
    }
    if (label.length > config.maxChars || label.split(' ').length > config.maxWords) {
      drop('a sentence, not a name', label);
      continue;
    }
    if (/[.!?]$/.test(label) && !/\d\.$/.test(label)) {
      drop('a sentence, not a name', label);
      continue;
    }

    counter += 1;
    kept.push({...card, id: 'n' + counter, level});
  }

  // --- nesting -------------------------------------------------------------
  //
  // **Document order is the tree.** These are design-canvas exports, and the
  // canvas emits a branch, then its topics, then each topic's sub-nodes,
  // before moving to the next branch. So a card's children are simply the
  // cards that follow it until one appears at its own level or shallower —
  // the oldest outline rule there is.
  //
  // Everything geometric was wrong here and this is why: a branch card is
  // drawn vertically *centred* against its children, so it often sits below
  // the first of them, and "the nearest card above" or "the nearest centre"
  // both pick the branch before it. Chapter 1 put `color` under `Form`
  // instead of `Picker input types` for exactly that reason. The export
  // already knows the answer; it was only a matter of not re-sorting it away.
  const items = new Map<string, OutlineItem>();
  for (const card of kept) {
    items.set(card.id, {
      id: card.id,
      label: card.title,
      level: card.level,
      x: card.x,
      y: card.y,
      w: card.w,
      h: card.h,
      children: [],
    });
  }

  const roots: OutlineItem[] = [];
  const open: {level: number; item: OutlineItem}[] = [];

  for (const card of kept) {
    const item = items.get(card.id);
    if (!item) continue;

    while (open.length > 0 && open[open.length - 1]!.level >= card.level) open.pop();

    const parent = open[open.length - 1];
    if (parent) parent.item.children.push(item);
    else roots.push(item);

    open.push({level: card.level, item});
  }

  const flat: OutlineItem[] = [];
  const flatten = (list: OutlineItem[]) => {
    for (const entry of list) {
      flat.push(entry);
      flatten(entry.children);
    }
  };
  flatten(roots);

  // --- tie the search text to the list -------------------------------------
  for (const line of allLines) {
    let best: OutlineItem | null = null;
    let bestDistance = Infinity;
    for (const item of flat) {
      if (item.y > line.y + 4) continue;
      const distance = line.y - item.y + Math.abs(line.x - item.x) / 4;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = item;
      }
    }
    line.outlineId = best ? best.id : null;
  }

  // The credits are a strip across the foot of the poster: the source line on
  // the left, "Crafted with … by …" on the right (R-1).
  //
  // Found by what they say, but anchored to the **bottom**, not unioned over
  // the whole page. The words also appear in the body — Chapter 1 cites
  // ebalbharati.in halfway down — and a union of those matches crops three
  // quarters of the map, which would then be stamped onto every printed page.
  const creditLines = allLines.filter((line) => isCredit(line.text));
  let creditsBox: Box | null = null;
  if (creditLines.length > 0) {
    const foot = Math.max(...creditLines.map((line) => line.y + line.h));
    // The strip is one or two lines tall; anything further up is body text.
    const band = creditLines.filter((line) => line.y + line.h >= foot - config.creditsBand);
    const left = Math.min(...band.map((line) => line.x));
    const top = Math.min(...band.map((line) => line.y));
    const right = Math.max(...band.map((line) => line.x + line.w));
    creditsBox = {x: left, y: top, w: right - left, h: foot - top};
  }

  return {
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    outline: roots,
    searchText: allLines,
    boxes: cards.map((card) => ({x: card.x, y: card.y, w: card.w, h: card.h})),
    creditsBox,
    diagnostics: {
      method,
      declared,
      levels: chosen.map(([signature, list]) => ({
        signature,
        count: list.length,
        samples: list.slice(0, 4).map((card) => card.title.slice(0, 32)),
      })),
      cards: cards.length,
      kept: flat.length,
      unlevelled: [...unlevelled.entries()]
        .map(([signature, list]) => ({
          signature,
          count: list.length,
          samples: list.slice(0, 10).map((card) => card.title.slice(0, 40)),
        }))
        .sort((a, b) => b.count - a.count),
      dropped: Object.entries(dropped).map(([reason, samples]) => ({reason, samples})),
    },
  };
}
