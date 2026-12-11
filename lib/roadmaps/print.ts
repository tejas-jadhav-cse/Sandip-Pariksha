import {PDFDocument, StandardFonts, rgb} from 'pdf-lib';
import sharp from 'sharp';
import type {Box} from './outline';

/**
 * Printing a roadmap (M10A §10, owner's decisions).
 *
 * Three things come out of here, and the order matters because only one of
 * them is any use at a desk:
 *
 *   - **Print this view** (`buildRegionPdf`) — the rectangle the student has
 *     on the whiteboard, on one sheet, turned portrait or landscape to suit
 *     its shape. This is what a student actually wants printed: the branch
 *     they are revising, at a size they can read.
 *   - **Print whole poster** (`buildPrintPdf`) — all of it, across A4
 *     landscape sheets, cut only where no card crosses the line. Landscape
 *     because a 1,700px poster fitted to portrait width lands at about 3.9pt;
 *     the wider sheet gets it to 5.7pt, which is small but readable.
 *   - **Download PDF** — the poster as one tall page, made by the browser,
 *     not here. Right on a screen, useless on paper.
 *
 * A page break through the middle of a card is the thing to avoid. Half a
 * definition at the bottom of page 3 and the other half at the top of page 4
 * is worse than a short page, so the cut goes to the last gap that fits and
 * the page is simply shorter.
 *
 * Every sheet, in every one of these, carries the creators' credits (R-1) and
 * says which chapter it is. Both sit in a band below the content, never over
 * it.
 */

/** A4 at 72 dpi, which is what pdf-lib measures in. */
export const A4 = {width: 595.28, height: 841.89};
/** The same sheet turned over. */
export const A4_LANDSCAPE = {width: A4.height, height: A4.width};
/** Room at the foot of every page for the credits and the page line. */
export const FOOTER_HEIGHT = 46;
const MARGIN = 18;
/** 10 mm, as the owner asked, for a card too tall to fit a page whole. */
const OVERLAP_MM = 10;

export interface PagePlan {
  /** Content rows this page shows, in the poster's own pixels. */
  startY: number;
  endY: number;
  /** True when the cut had to go through a card because it is page-sized. */
  forced: boolean;
}

export interface PlanOptions {
  /** How many content pixels fit on one page once it is fitted to width. */
  sliceHeight: number;
  /** Pixels of repeat when a cut has to go through a card. */
  overlap: number;
}

/**
 * Where the pages may be cut.
 *
 * The gaps are read off the card boxes: any row no card crosses is a place a
 * reader will not miss anything. The cut goes to the **last** such row before
 * the page is full, so pages are as full as they can be without splitting
 * anything.
 */
export function planPages(
  boxes: readonly Box[],
  contentHeight: number,
  options: PlanOptions,
): PagePlan[] {
  const {sliceHeight, overlap} = options;
  if (contentHeight <= 0 || sliceHeight <= 0) return [];

  const cards = boxes.filter((box) => box.h > 0);

  /** How many cards a cut at this row would pass through. */
  const crossings = (y: number): number =>
    cards.reduce((count, box) => (box.y < y && box.y + box.h > y ? count + 1 : count), 0);

  // Where a cut could go: a card's top or bottom edge, since the number of
  // cards crossed only changes at an edge.
  const edges = [...new Set(cards.flatMap((box) => [box.y, box.y + box.h]))].sort((a, b) => a - b);

  const pages: PagePlan[] = [];
  let cursor = 0;
  let guard = 0;

  while (cursor < contentHeight && guard++ < 10_000) {
    const full = cursor + sliceHeight;
    if (full >= contentHeight) {
      pages.push({startY: cursor, endY: contentHeight, forced: false});
      break;
    }

    // Where to cut, in order of preference.
    //
    // 1. A clean row, as low as possible: nothing crosses it, so nothing is
    //    disturbed and the page is as full as it can be.
    // 2. Failing that, the lowest row whose crossed cards can all be
    //    **repeated whole** on the next page — that is, every one of them
    //    starts at or after this page did. The page is as full as possible
    //    and no card is lost.
    // 3. Failing even that, the row crossing the fewest cards.
    //
    // Second place matters more than it looks. Choosing by fewest-crossings
    // alone will happily cut at a row that orphans a card which would have
    // fitted on this page — it crosses only one, after all — and that card
    // then fits on no page at all.
    const candidates = edges.filter((edge) => edge > cursor && edge <= full);

    let bestCut = -1;
    let bestCrossings = Number.POSITIVE_INFINITY;
    let repeatable = -1;

    for (const edge of candidates) {
      const crossed = cards.filter((box) => box.y < edge && box.y + box.h > edge);
      if (crossed.length === 0) {
        bestCut = edge;
        bestCrossings = 0;
        continue;
      }
      if (crossed.every((box) => box.y > cursor)) repeatable = edge;
      if (crossed.length < bestCrossings) {
        bestCrossings = crossed.length;
        if (bestCut < 0 || crossings(bestCut) > 0) bestCut = edge;
      }
    }

    if (bestCrossings > 0 && repeatable > 0) {
      bestCut = repeatable;
      bestCrossings = crossings(repeatable);
    }

    // No edge in range at all — a blank stretch of poster. Fill the page.
    if (bestCut < 0) {
      if (crossings(full) === 0) {
        pages.push({startY: cursor, endY: full, forced: false});
        cursor = full;
        continue;
      }
      bestCut = full;
      bestCrossings = crossings(full);
    }

    if (bestCrossings === 0) {
      pages.push({startY: cursor, endY: bestCut, forced: false});
      cursor = bestCut;
      continue;
    }

    // Nowhere on this page is free of cards. That happens where two columns
    // of the poster overlap continuously for longer than a sheet, which a
    // landscape page is short enough to hit.
    //
    // Cut where the fewest cards are crossed — and then start the next page
    // at the **top of the highest card the cut went through**, so that card
    // is repeated in full rather than left in halves. A reader never has to
    // join two pieces of a definition; they see the top of it at the foot of
    // one page and the whole of it on the next.
    const crossed = cards.filter((box) => box.y < bestCut && box.y + box.h > bestCut);
    const highestCrossed = Math.min(...crossed.map((box) => box.y));
    pages.push({startY: cursor, endY: bestCut, forced: true});
    cursor = Math.max(cursor + 1, Math.min(highestCrossed, bestCut - overlap));
  }

  return pages;
}

/**
 * Cards a plan would cut in half.
 *
 * The one rule printing has to keep, named so the unit test and the browser
 * test check the same thing: every card sits wholly on some page.
 *
 * The only card allowed not to is one that could not possibly fit — taller
 * than a whole sheet, so there is nowhere on any page for it to sit whole.
 *
 * It used to excuse anything overlapping a page marked `forced`, which was a
 * hole big enough to drive the bug through: `forced` means the *plan* had to
 * cut somewhere imperfect, and that excused every ordinary card near the cut
 * along with the one that caused it. A test that cannot fail does not count.
 */
export function splitCards(boxes: readonly Box[], pages: readonly PagePlan[]): Box[] {
  const tallestPage = pages.reduce((most, page) => Math.max(most, page.endY - page.startY), 0);

  return boxes.filter((card) => {
    const bottom = card.y + card.h;
    const whole = pages.some((page) => card.y >= page.startY && bottom <= page.endY + 0.001);
    if (whole) return false;
    // Taller than any sheet: nothing could have been done for it.
    return card.h <= tallestPage;
  });
}

export interface PrintInput {
  /** The whole poster, rendered once. */
  raster: Uint8Array;
  width: number;
  height: number;
  boxes: readonly Box[];
  creditsBox: Box | null;
  /** "Chapter 1 · Advanced Web Designing". */
  title: string;
}

export interface PrintResult {
  bytes: Uint8Array;
  plan: PagePlan[];
  /** False only when the poster has no credits line to crop (R-1). */
  hasCredits: boolean;
}

interface Cropped {
  bytes: Uint8Array;
  width: number;
  height: number;
}

async function crop(
  raster: Uint8Array,
  posterWidth: number,
  posterHeight: number,
  box: Box,
  pad = 0,
): Promise<Cropped | null> {
  const left = Math.max(0, Math.round(box.x - pad));
  const top = Math.max(0, Math.round(box.y - pad));
  const width = Math.min(Math.round(box.w + pad * 2), posterWidth - left);
  const height = Math.min(Math.round(box.h + pad * 2), posterHeight - top);
  if (width <= 0 || height <= 0) return null;

  const bytes = await sharp(raster, {limitInputPixels: false})
    .extract({left, top, width, height})
    .png()
    .toBuffer();
  return {bytes: new Uint8Array(bytes), width, height};
}

/**
 * The band at the foot of every sheet: the creators' credits, then a line
 * saying what this is (R-1).
 *
 * Shared by all three outputs on purpose. The rule is that no sheet of a
 * roadmap leaves this building without the credits on it, and a rule enforced
 * in one function cannot be forgotten in one of three copies.
 */
interface Credits {
  /** Embedded **once** and drawn on every page. */
  image: Awaited<ReturnType<PDFDocument['embedPng']>>;
  width: number;
  height: number;
}

function drawFooter(
  page: ReturnType<PDFDocument['addPage']>,
  font: Awaited<ReturnType<PDFDocument['embedFont']>>,
  credits: Credits | null,
  caption: string,
  sheetWidth: number,
): void {
  const usableWidth = sheetWidth - MARGIN * 2;

  if (credits) {
    // Full width, at the poster's own proportions: squeezing a 1,500px strip
    // into a corner would make the creators' names unreadable, which is the
    // point of R-1.
    let width = usableWidth;
    let height = (credits.height / credits.width) * width;
    const ceiling = FOOTER_HEIGHT - 22;
    if (height > ceiling) {
      width *= ceiling / height;
      height = ceiling;
    }
    page.drawImage(credits.image, {x: MARGIN, y: MARGIN + 14, width, height});
  }

  page.drawText(caption, {x: MARGIN, y: MARGIN, size: 8, font, color: rgb(0.42, 0.42, 0.42)});
}

/**
 * The whole poster across A4 **landscape** sheets.
 *
 * Landscape is the owner's call and it is an arithmetic one: 93% of a chapter
 * poster's text is 16px, and fitting 1,700px to portrait width reduces it to
 * about 3.9pt — present on the page and not readable at a desk. The wider
 * sheet gets the same text to 5.7pt over roughly twice as many pages, which
 * is the trade worth making for the one output meant to be read on paper.
 *
 * From the raster rather than from the live page: the cut points are chosen
 * here, and no browser pagination can be told to use them.
 */
export async function buildPrintPdf(input: PrintInput): Promise<PrintResult> {
  const sheet = A4_LANDSCAPE;
  const usableWidth = sheet.width - MARGIN * 2;
  const usableHeight = sheet.height - MARGIN * 2 - FOOTER_HEIGHT;

  // One content pixel is this many points once the poster is fitted to the
  // page width; the slice height follows from what is left vertically.
  const scale = usableWidth / input.width;
  const sliceHeight = Math.floor(usableHeight / scale);
  const overlap = Math.round(((OVERLAP_MM / 25.4) * 72) / scale);

  const plan = planPages(input.boxes, input.height, {sliceHeight, overlap});

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const cropped = input.creditsBox
    ? await crop(input.raster, input.width, input.height, input.creditsBox, 6)
    : null;
  // Once, not once per page: ten pages each embedding their own copy of the
  // same strip is ten copies in the file.
  const credits: Credits | null = cropped
    ? {image: await pdf.embedPng(cropped.bytes), width: cropped.width, height: cropped.height}
    : null;

  for (const [index, slice] of plan.entries()) {
    const top = Math.round(slice.startY);
    const sliced = await crop(input.raster, input.width, input.height, {
      x: 0,
      y: top,
      w: input.width,
      h: Math.max(1, Math.round(slice.endY - slice.startY)),
    });
    if (!sliced) continue;

    const image = await pdf.embedPng(sliced.bytes);
    const page = pdf.addPage([sheet.width, sheet.height]);

    const drawHeight = (image.height / image.width) * usableWidth;
    page.drawImage(image, {
      x: MARGIN,
      y: sheet.height - MARGIN - drawHeight,
      width: usableWidth,
      height: drawHeight,
    });

    drawFooter(
      page,
      font,
      credits,
      `${input.title} · page ${index + 1} of ${plan.length}`,
      sheet.width,
    );
  }

  return {bytes: await pdf.save(), plan, hasCredits: credits !== null};
}

export interface RegionInput {
  raster: Uint8Array;
  width: number;
  height: number;
  creditsBox: Box | null;
  title: string;
  /** The rectangle the student has on screen, in poster pixels. */
  region: Box;
}

/**
 * One sheet showing exactly what is on the whiteboard — the main Print.
 *
 * This is the output a student has a use for: the branch they are revising,
 * on one page, as large as a sheet of A4 allows. Whole-poster printing exists
 * for the teacher who wants it on the wall.
 *
 * The sheet turns to suit the region. A wide selection on a portrait page
 * would be reduced to fit the narrow dimension and waste half the paper; the
 * orientation follows the shape of what was asked for, so the content always
 * fills the sheet.
 *
 * Cropped from the stored raster rather than re-rendered. The browser is not
 * involved, so this costs a crop and an embed, and the printed region is
 * pixel-for-pixel what was on screen.
 */
export async function buildRegionPdf(input: RegionInput): Promise<PrintResult> {
  // Clamp to the poster: a student can pan past the edge, and the rectangle
  // they send is whatever their viewport covered.
  const x = Math.max(0, Math.min(Math.round(input.region.x), input.width - 1));
  const y = Math.max(0, Math.min(Math.round(input.region.y), input.height - 1));
  const w = Math.max(1, Math.min(Math.round(input.region.w), input.width - x));
  const h = Math.max(1, Math.min(Math.round(input.region.h), input.height - y));

  const sheet = w >= h ? A4_LANDSCAPE : A4;
  const usableWidth = sheet.width - MARGIN * 2;
  const usableHeight = sheet.height - MARGIN * 2 - FOOTER_HEIGHT;

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const cropped = input.creditsBox
    ? await crop(input.raster, input.width, input.height, input.creditsBox, 6)
    : null;
  // Once, not once per page: ten pages each embedding their own copy of the
  // same strip is ten copies in the file.
  const credits: Credits | null = cropped
    ? {image: await pdf.embedPng(cropped.bytes), width: cropped.width, height: cropped.height}
    : null;

  const piece = await crop(input.raster, input.width, input.height, {x, y, w, h});
  if (!piece) throw new Error('That part of the roadmap is empty.');

  const image = await pdf.embedPng(piece.bytes);
  const page = pdf.addPage([sheet.width, sheet.height]);

  // Fit inside the box rather than filling it: the whole region has to be on
  // the sheet, which is the one thing "print what I am looking at" promises.
  const scale = Math.min(usableWidth / image.width, usableHeight / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  page.drawImage(image, {
    x: MARGIN + (usableWidth - drawWidth) / 2,
    y: sheet.height - MARGIN - drawHeight - Math.max(0, (usableHeight - drawHeight) / 2),
    width: drawWidth,
    height: drawHeight,
  });

  drawFooter(page, font, credits, input.title, sheet.width);

  return {
    bytes: await pdf.save(),
    plan: [{startY: y, endY: y + h, forced: false}],
    hasCredits: credits !== null,
  };
}
