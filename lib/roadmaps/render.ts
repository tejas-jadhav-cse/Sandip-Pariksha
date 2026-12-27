import {mkdir, writeFile} from 'node:fs/promises';
import {dirname, join, relative, resolve, sep} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import sharp from 'sharp';
import type {Browser, Page} from 'playwright';
import type {Bundle} from './bundle';
import {missingReferences} from './bundle';
import {type Box, type OutlineItem, type SearchLine, readOutline, waitForPoster} from './outline';
import {type PagePlan, buildPrintPdf} from './print';
import {pruneBenefitChildren} from './outline-clean';
import {sortByCode} from './outline-order';

/**
 * Rendering an uploaded roadmap, once (M10A §3).
 *
 * Everything we keep about a poster comes from this one page load: how big it
 * is, the concept list, the search text, a thumbnail and a print PDF. Opening
 * it repeatedly would be slower and, worse, could disagree with itself.
 *
 * The page is watched while it loads. A roadmap whose script or font is
 * missing does not fail — it renders a blank canvas and would ingest as an
 * empty roadmap, which is the worst kind of failure because it looks like it
 * worked. So every request the page makes **to its own files** is recorded,
 * and a single one that fails ends the ingest with the name of the file.
 *
 * Requests to anywhere else are a different matter. The viewer serves these
 * pages under a Content-Security-Policy that blocks outside calls (§6), so a
 * page reaching for Google Fonts will lose them in front of students whatever
 * happens here. That is worth telling a teacher and is not worth refusing the
 * upload over, so it is a warning.
 */

export interface RenderedRoadmap {
  width: number;
  height: number;
  outline: OutlineItem[];
  searchText: SearchLine[];
  thumbnail: Uint8Array;
  /**
   * The whole poster as one PNG, at its own size.
   *
   * Kept because "Print this view" crops an arbitrary rectangle out of it on
   * request (§10). Re-rendering the page per print would mean a browser in
   * the request path, for something a crop answers in milliseconds.
   */
  raster: Uint8Array;
  /** The poster as one tall page — "Download PDF". Null when faculty sent one. */
  pdf: Uint8Array | null;
  /** The same poster across A4 pages — "Print". */
  printPdf: Uint8Array | null;
  printPlan: PagePlan[];
  boxes: Box[];
  creditsBox: Box | null;
  warnings: string[];
  diagnostics: {
    method: string;
    declared: {branches: number; topics: number; subNodes: number} | null;
    levels: {signature: string; count: number}[];
    cards: number;
    kept: number;
  };
}

export type RenderOutcome =
  {ok: true; rendered: RenderedRoadmap} | {ok: false; reason: string; warnings: string[]};

/** 640px wide, cropped to the top — where a poster puts its title. */
const THUMBNAIL_WIDTH = 640;
const THUMBNAIL_MAX_HEIGHT = 520;

export interface RenderOptions {
  /** Skip both PDFs when faculty supplied their own. */
  makePdf?: boolean;
  /** "Chapter 1 · Advanced Web Designing", for the printed footer. */
  title?: string;
  /** Called with 0–100 as the job goes, for the faculty table. */
  onProgress?: (percent: number, step: string) => void;
}

/** Writes a bundle to disk so a browser can open it the way a student will. */
export async function writeBundle(bundle: Bundle, root: string): Promise<string> {
  for (const [path, bytes] of Object.entries(bundle.files)) {
    const target = join(root, path);
    await mkdir(dirname(target), {recursive: true});
    await writeFile(target, bytes);
  }
  return join(root, bundle.entryFile);
}

/**
 * The disk path a `file:` URL names.
 *
 * Not `pathname` with its first slash cut off: that is right for `/C:/x` and
 * turns Linux's `/tmp/x` into a relative path, so every roadmap was refused
 * as somebody else's file on the server and nowhere else (D-170).
 */
export function filePathOf(url: string, windows = process.platform === 'win32'): string {
  return fileURLToPath(url, {windows});
}

/** Whether a request is for one of the roadmap's own files. */
export function isOwnResource(pageUrl: string, requestUrl: string, root: string): boolean {
  if (requestUrl.startsWith('file:')) {
    try {
      const path = resolve(filePathOf(requestUrl));
      const inside = relative(resolve(root), path);
      return inside !== '' && !inside.startsWith('..') && !inside.startsWith(`..${sep}`);
    } catch {
      return false;
    }
  }
  try {
    return new URL(requestUrl).origin === new URL(pageUrl).origin;
  } catch {
    return false;
  }
}

/** The name to show a teacher for a file the page could not load. */
export function relativeName(requestUrl: string, root: string): string {
  try {
    if (requestUrl.startsWith('file:')) {
      return relative(resolve(root), resolve(filePathOf(requestUrl)))
        .split(sep)
        .join('/');
    }
    return new URL(requestUrl).pathname.replace(/^\/+/, '');
  } catch {
    return requestUrl;
  }
}

export async function renderRoadmap(
  browser: Browser,
  bundle: Bundle,
  root: string,
  options: RenderOptions = {},
): Promise<RenderOutcome> {
  const progress = options.onProgress ?? (() => undefined);
  const warnings: string[] = [];

  // Read before rendering: a reference the markup names and the bundle does
  // not have is already an answer, and a cheaper one.
  const missingInMarkup = missingReferences(bundle);

  progress(10, 'writing the files out');
  const entry = await writeBundle(bundle, root);
  const entryUrl = pathToFileURL(entry).href;

  // deviceScaleFactor 1 on purpose: the card boxes are read in CSS pixels and
  // then used to crop the raster, so a scale factor of anything else would
  // slice the printed pages in the wrong places. Saying it here means the
  // render does not inherit it from whichever Playwright project is running.
  const context = await browser.newContext({
    viewport: {width: 1700, height: 1200},
    deviceScaleFactor: 1,
  });
  const page: Page = await context.newPage();

  // The uploaded HTML runs here, inside the worker's network. It may load
  // its own files and inline data, and nothing else: no other file on the
  // worker's disk, no Postgres or Redis by name, no cloud metadata address
  // (OWASP review, A10 SSRF). The `request` listener below still sees an
  // outside request before it is refused, so the teacher is still told.
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (isOwnResource(entryUrl, url, root) || /^(data|blob):/i.test(url)) {
      return route.continue();
    }
    return route.abort('blockedbyclient');
  });

  const missingAtRender = new Set<string>();
  const outside = new Set<string>();

  const missed = (url: string) => {
    if (isOwnResource(entryUrl, url, root)) missingAtRender.add(relativeName(url, root));
  };

  // Every request to somewhere else is noted, not only the ones that fail.
  // A fetch that **succeeds** here is the dangerous case: it works on the
  // teacher's machine and is blocked by the viewer's CSP in front of the
  // class, which is the hardest kind of problem to be told about later.
  page.on('request', (request) => {
    const url = request.url();
    if (isOwnResource(entryUrl, url, root)) return;
    if (!/^https?:/i.test(url)) return;
    try {
      outside.add(new URL(url).host || url);
    } catch {
      outside.add(url);
    }
  });

  page.on('requestfailed', (request) => missed(request.url()));
  page.on('response', (response) => {
    if (response.status() >= 400) missed(response.url());
  });

  try {
    progress(25, 'opening the page');
    await page.goto(entryUrl, {waitUntil: 'networkidle', timeout: 60_000});
    await waitForPoster(page);

    const missing = [...new Set([...missingInMarkup, ...missingAtRender])].sort();
    if (missing.length > 0) {
      return {
        ok: false,
        reason: `The page needs a file that is not in the upload: ${missing.join(', ')}`,
        warnings,
      };
    }

    if (outside.size > 0) {
      // Not a refusal: the page works, but it will look different to a
      // student, because the viewer's CSP will not let it reach these.
      warnings.push(
        `This page tries to load files from ${[...outside].sort().join(', ')}. Students' browsers will not be allowed to fetch them, so those fonts or images will not appear. Save the roadmap with its files included.`,
      );
    }

    progress(45, 'reading the concept list');
    const read = await readOutline(page);
    if (read.outline.length === 0) {
      return {ok: false, reason: 'No topics could be read from that page.', warnings};
    }

    // One raster for everything that follows. Two screenshots of the same
    // page can differ — a late font, a lazy image — and then the thumbnail
    // would not match the pages printed from it.
    progress(65, 'photographing the poster');
    const raster = await page.screenshot({fullPage: true, type: 'png'});

    // What the browser actually produced, which is not always what the
    // document said: a poster wider than the viewport, a scrollbar, a
    // rounding. Cropping to a width the image does not have throws, so the
    // image's own size is the one everything downstream is cut against.
    const shot = await sharp(raster, {limitInputPixels: false}).metadata();
    const width = Math.min(read.width, shot.width ?? read.width);
    const height = Math.min(read.height, shot.height ?? read.height);

    progress(72, 'making the thumbnail');
    const thumbnail = new Uint8Array(
      await sharp(raster, {limitInputPixels: false})
        .extract({
          left: 0,
          top: 0,
          width,
          height: Math.min(height, THUMBNAIL_MAX_HEIGHT),
        })
        .resize({width: Math.min(THUMBNAIL_WIDTH, width)})
        .webp({quality: 82})
        .toBuffer(),
    );

    let pdf: Uint8Array | null = null;
    let printPdf: Uint8Array | null = null;
    let printPlan: PagePlan[] = [];

    if (options.makePdf !== false) {
      progress(82, 'making the file to download');
      // One tall page at the content's own width, backgrounds included: on a
      // screen a roadmap is a poster, not a document.
      pdf = await page.pdf({
        width: `${read.width}px`,
        height: `${read.height}px`,
        printBackground: true,
        pageRanges: '1',
      });

      progress(92, 'making the file to print');
      // And the same poster across A4 pages, cut only where no card crosses
      // the line — because 7,900 pixels on one sheet is a grey blur.
      const printed = await buildPrintPdf({
        raster: new Uint8Array(raster),
        width,
        height,
        boxes: read.boxes,
        creditsBox: read.creditsBox,
        title: options.title ?? 'Roadmap',
      });
      printPdf = printed.bytes;
      printPlan = printed.plan;
      if (!printed.hasCredits) {
        warnings.push('No credits line was found on this poster, so printed pages carry none.');
      }
    }

    progress(100, 'done');
    return {
      ok: true,
      rendered: {
        width: read.width,
        height: read.height,
        // The List reads in syllabus order, without the bullet points of an
        // "Advantages" argument. The map is never reordered or pruned — the
        // diagnostics above still count everything the poster contains, which
        // is what the counts are checked against.
        outline: sortByCode(pruneBenefitChildren(read.outline)),
        searchText: read.searchText,
        thumbnail,
        raster: new Uint8Array(raster),
        pdf,
        printPdf,
        printPlan,
        boxes: read.boxes,
        creditsBox: read.creditsBox,
        warnings,
        diagnostics: {
          method: read.diagnostics.method,
          declared: read.diagnostics.declared,
          levels: read.diagnostics.levels.map(({signature, count}) => ({signature, count})),
          cards: read.diagnostics.cards,
          kept: read.diagnostics.kept,
        },
      },
    };
  } finally {
    await context.close();
  }
}

export {THUMBNAIL_WIDTH};
