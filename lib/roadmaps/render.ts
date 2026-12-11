import {chromium, type Browser} from 'playwright';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import type {PosterSnapshot} from './types';

/**
 * Rendering a roadmap poster so its structure can be read (D-75).
 *
 * The posters are design-canvas exports: a bundle and a script that builds
 * the page when it opens. Nothing useful is in the markup, so the only way to
 * the structure is to open the page and look at what it built.
 *
 * This is the one impure step. Everything downstream takes the snapshot it
 * returns and is a pure function, so the extractors are unit-tested against a
 * saved snapshot without a browser anywhere near the test.
 *
 * The page is also what the tiles are rendered from, so hotspots and image
 * share one coordinate space and can never drift apart. The uploaded PDF is
 * kept byte-for-byte as the "Original poster" download (R-2) and is not used
 * for either.
 */

/** Long enough for the bundle to unpack and lay out; it is not on a network. */
const SETTLE_MS = 3500;

/** Only used when a poster does not declare its own size. */
const DEFAULT_WIDTH = 1645;

export interface RenderOptions {
  /** Extra settle time for a very large poster. */
  settleMs?: number;
  /** Overrides the poster's declared width. For tests only. */
  width?: number;
}

/**
 * The size the poster was authored at, from the design-canvas props it
 * carries. Read from the file rather than the rendered page, because the
 * page has already laid itself out by the time we could ask it.
 */
export async function readDesignSize(
  htmlPath: string,
): Promise<{width: number; height: number} | null> {
  const html = await readFile(htmlPath, 'utf8');
  const match = html.match(
    /&quot;width&quot;:\s*(\d+)\s*,\s*&quot;height&quot;:\s*(\d+)|"width":\s*(\d+)\s*,\s*"height":\s*(\d+)/,
  );
  if (!match) return null;

  const width = Number(match[1] ?? match[3]);
  const height = Number(match[2] ?? match[4]);
  return Number.isFinite(width) && width > 0 ? {width, height} : null;
}

export async function snapshotPoster(
  htmlPath: string,
  options: RenderOptions = {},
): Promise<PosterSnapshot> {
  const browser = await chromium.launch();
  try {
    return await snapshotWith(browser, htmlPath, options);
  } finally {
    await browser.close();
  }
}

/** Reuses one browser across several posters — a bulk upload opens seven. */
export async function snapshotWith(
  browser: Browser,
  htmlPath: string,
  options: RenderOptions = {},
): Promise<PosterSnapshot> {
  // The posters are fluid: open one in a wider window and every box moves.
  // Hotspots have to land on the same pixels next revision as this one, so
  // the width is the one the poster itself declares, never the window's.
  const design = await readDesignSize(htmlPath);
  const width = options.width ?? design?.width ?? DEFAULT_WIDTH;

  const context = await browser.newContext({
    viewport: {width, height: 1200},
    // A device ratio here would only make the numbers harder to reason
    // about. Tiles are rendered separately at the ratio they need.
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  try {
    await page.goto(pathToFileURL(htmlPath).href, {waitUntil: 'networkidle'});
    await page.waitForTimeout(options.settleMs ?? SETTLE_MS);

    // Grow the viewport to the whole document, so every box is measured
    // against the document origin and nothing is scrolled out of view.
    const size = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
    }));
    await page.setViewportSize({width: size.width, height: Math.min(size.height, 32000)});
    await page.waitForTimeout(400);

    // Sent as source rather than as a function reference. The bundler wraps
    // named functions in a `__name` helper that exists in our module and not
    // in the page, so passing the reference fails there; defining the helper
    // inside this one expression keeps the fix out of the poster's own
    // globals, which we are in the middle of measuring.
    const source = `(() => { const __name = (fn) => fn; return (${readSnapshot.toString()})(); })()`;
    return (await page.evaluate(source)) as PosterSnapshot;
  } finally {
    await context.close();
  }
}

/**
 * Runs inside the page. Self-contained on purpose: nothing from the module
 * scope is available here.
 */
function readSnapshot(): PosterSnapshot {
  const round = (value: number) => Math.round(value * 10) / 10;
  const boxOf = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return {
      x: round(rect.x + window.scrollX),
      y: round(rect.y + window.scrollY),
      w: round(rect.width),
      h: round(rect.height),
    };
  };

  const depthOf = (element: Element) => {
    let depth = 0;
    for (let node = element.parentElement; node; node = node.parentElement) depth += 1;
    return depth;
  };

  const all = [...document.querySelectorAll('*')];

  // --- Cards -------------------------------------------------------------
  //
  // A card is a visible box big enough to hold a label. The posters draw
  // every node as one, and give each level its own fill, border and radius.
  const cards = [];
  let index = 0;

  for (const element of all) {
    if (element instanceof SVGElement) continue;

    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 14) continue;

    const borderWidth = parseFloat(style.borderTopWidth) || 0;
    const radius = parseFloat(style.borderTopLeftRadius) || 0;
    const filled = style.backgroundColor !== 'rgba(0, 0, 0, 0)';
    if (borderWidth === 0 && !(filled && radius > 0)) continue;

    const text = (element instanceof HTMLElement ? element.innerText : element.textContent) ?? '';
    const trimmed = text.trim();
    if (trimmed.length === 0) continue;

    cards.push({
      index: index++,
      box: boxOf(element),
      style: {
        background: style.backgroundColor,
        borderWidth: round(borderWidth),
        borderColor: style.borderTopColor,
        radius: round(radius),
        key: `${style.backgroundColor}|${round(borderWidth)}|${style.borderTopColor}|${round(radius)}`,
      },
      text: trimmed,
      lines: trimmed
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      depth: depthOf(element),
    });
  }

  // --- Edges -------------------------------------------------------------
  //
  // Axis-aligned SVG segments: a vertical bus per parent and a horizontal
  // stub into each child. A segment's bounding box IS the segment, which is
  // why no path parsing is needed.
  const edges = [];
  for (const path of document.querySelectorAll('svg path, svg line')) {
    const stroke = getComputedStyle(path).stroke;
    if (!stroke || stroke === 'none') continue;

    const box = boxOf(path);
    const long = Math.max(box.w, box.h);
    const short = Math.min(box.w, box.h);
    // A connector is long and thin. An icon glyph is neither.
    if (long < 12 || short > 4) continue;

    edges.push({
      box,
      stroke,
      orientation: box.w >= box.h ? ('horizontal' as const) : ('vertical' as const),
    });
  }

  // --- Text lines --------------------------------------------------------
  //
  // One row per visible run of text, for search. Taken from leaf elements so
  // a line is not counted once for every ancestor that contains it.
  const lines = [];
  for (const element of all) {
    if (element instanceof SVGElement) continue;
    if (element.children.length > 0) continue;

    const text = (element.textContent ?? '').trim();
    if (text.length === 0) continue;

    const box = boxOf(element);
    if (box.w === 0 || box.h === 0) continue;

    lines.push({text, box});
  }

  // --- Header and credits -------------------------------------------------
  const bodyText = document.body.innerText;
  const headerMatch = bodyText.match(/\d+\s*branches?[^\n]{0,60}?sub-?nodes?/i);

  // The credits are found by their words, not by "the bottom 6% of the page"
  // — a heuristic that is wrong the first time a poster grows a footer.
  const creditsPattern = /crafted with|tejas jadhav|sai kannadkar|balbharati/i;
  let creditsBox = null;
  let creditsText = null;

  const creditsHits = all.filter(
    (element) =>
      !(element instanceof SVGElement) &&
      element.children.length === 0 &&
      creditsPattern.test(element.textContent ?? ''),
  );

  if (creditsHits.length > 0) {
    // The footer, not every mention. These posters also cite Balbharati as a
    // source part-way down, and taking the union of all of them produced a
    // "credits box" six thousand pixels tall — which would have protected
    // most of the poster from every overlay (R-1) and looked like the rule
    // working.
    //
    // So the matches are clustered vertically and the LAST cluster wins: the
    // credits footer is the bottom-most run of them, whatever else matched.
    const hits = creditsHits
      .map((element) => ({element, box: boxOf(element)}))
      .sort((a, b) => a.box.y - b.box.y);

    const CLUSTER_GAP = 80;
    let cluster = [hits[0]!];
    for (let index = 1; index < hits.length; index += 1) {
      const previous = hits[index - 1]!;
      const current = hits[index]!;
      if (current.box.y - (previous.box.y + previous.box.h) > CLUSTER_GAP) cluster = [current];
      else cluster.push(current);
    }

    const boxes = cluster.map((hit) => hit.box);
    const x = Math.min(...boxes.map((box) => box.x));
    const y = Math.min(...boxes.map((box) => box.y));
    const right = Math.max(...boxes.map((box) => box.x + box.w));
    const bottom = Math.max(...boxes.map((box) => box.y + box.h));
    const pad = 8;

    creditsBox = {
      x: round(x - pad),
      y: round(y - pad),
      w: round(right - x + pad * 2),
      h: round(bottom - y + pad * 2),
    };
    creditsText = cluster
      .map((hit) => (hit.element.textContent ?? '').trim())
      .filter(Boolean)
      .join(' · ');
  }

  return {
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    cards,
    edges,
    lines,
    header: headerMatch ? headerMatch[0] : null,
    creditsBox,
    creditsText,
  };
}
