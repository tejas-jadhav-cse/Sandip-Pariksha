import {PDFDocument, StandardFonts, rgb} from 'pdf-lib';
import sharp from 'sharp';
import type {Box} from './outline';

/**
 * The print-ready PDF (M10A §10, owner's note).
 *
 * "Download PDF" hands back the poster as one tall page, which is right for
 * reading on a screen and useless on paper: 7,900 pixels squeezed onto A4 is
 * a grey blur. "Print" is this — the same poster across A4 pages, **cut only
 * where no card crosses the line**.
 *
 * A page break through the middle of a card is the thing to avoid. Half a
 * definition at the bottom of page 3 and the other half at the top of page 4
 * is worse than a short page, so the cut goes to the last gap that fits and
 * the page is simply shorter.
 *
 * Every page carries the creators' credits (R-1) and says where it is in the
 * sequence. Both sit in a band below the content, never over it.
 */

/** A4 portrait at 72 dpi, which is what pdf-lib measures in. */
export const A4 = {width: 595.28, height: 841.89};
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

  // Rows a card occupies, merged. Everything else is a gap.
  const spans = boxes
    .filter((box) => box.h > 0)
    .map((box) => [box.y, box.y + box.h] as [number, number])
    .sort((a, b) => a[0] - b[0]);

  const merged: [number, number][] = [];
  for (const [top, bottom] of spans) {
    const last = merged[merged.length - 1];
    if (last && top <= last[1]) last[1] = Math.max(last[1], bottom);
    else merged.push([top, bottom]);
  }

  const pages: PagePlan[] = [];
  let cursor = 0;
  let guard = 0;

  while (cursor < contentHeight && guard++ < 10_000) {
    const full = cursor + sliceHeight;
    if (full >= contentHeight) {
      pages.push({startY: cursor, endY: contentHeight, forced: false});
      break;
    }

    // The last card that starts before the page fills and ends after it is
    // the one a naive cut would slice; the break goes above it.
    let cut = -1;
    for (const [top, bottom] of merged) {
      if (top >= full) break;
      if (bottom <= full) cut = Math.max(cut, bottom);
    }

    const crossing = merged.find(([top, bottom]) => top < full && bottom > full);
    if (!crossing) {
      pages.push({startY: cursor, endY: full, forced: false});
      cursor = full;
      continue;
    }

    if (cut > cursor) {
      pages.push({startY: cursor, endY: cut, forced: false});
      cursor = cut;
      continue;
    }

    // One card is taller than a whole page: cut inside it and repeat a strip
    // so a reader can join the two halves.
    pages.push({startY: cursor, endY: full, forced: true});
    cursor = Math.max(cursor + 1, full - overlap);
  }

  return pages;
}

/**
 * Cards a plan would cut in half.
 *
 * The one rule printing has to keep, named so both the unit test and the
 * browser test check the same thing: a card sits wholly on one page, unless
 * it is taller than a page and the plan admits as much.
 */
export function splitCards(boxes: readonly Box[], pages: readonly PagePlan[]): Box[] {
  return boxes.filter((card) => {
    const bottom = card.y + card.h;
    const whole = pages.some((page) => card.y >= page.startY && bottom <= page.endY + 0.001);
    if (whole) return false;
    return !pages.some((page) => page.forced && card.y < page.endY && bottom > page.startY);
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

/**
 * Builds the A4 version from the rendered poster.
 *
 * From the raster rather than from the live page: the cut points are chosen
 * here, and no browser pagination can be told to use them.
 */
export async function buildPrintPdf(input: PrintInput): Promise<PrintResult> {
  const usableWidth = A4.width - MARGIN * 2;
  const usableHeight = A4.height - MARGIN * 2 - FOOTER_HEIGHT;

  // One content pixel is this many points once the poster is fitted to the
  // page width; the slice height follows from what is left vertically.
  const scale = usableWidth / input.width;
  const sliceHeight = Math.floor(usableHeight / scale);
  const overlap = Math.round(((OVERLAP_MM / 25.4) * 72) / scale);

  const plan = planPages(input.boxes, input.height, {sliceHeight, overlap});

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);

  // The credits, cropped once and placed on every page (R-1).
  let credits: {bytes: Uint8Array; width: number; height: number} | null = null;
  if (input.creditsBox) {
    const box = input.creditsBox;
    const pad = 6;
    const left = Math.max(0, Math.round(box.x - pad));
    const top = Math.max(0, Math.round(box.y - pad));
    const width = Math.min(Math.round(box.w + pad * 2), input.width - left);
    const height = Math.min(Math.round(box.h + pad * 2), input.height - top);
    if (width > 0 && height > 0) {
      const bytes = await sharp(input.raster, {limitInputPixels: false})
        .extract({left, top, width, height})
        .png()
        .toBuffer();
      credits = {bytes: new Uint8Array(bytes), width, height};
    }
  }

  const creditsImage = credits ? await pdf.embedPng(credits.bytes) : null;

  for (const [index, slice] of plan.entries()) {
    const height = Math.max(1, Math.round(slice.endY - slice.startY));
    const sliceBytes = await sharp(input.raster, {limitInputPixels: false})
      .extract({
        left: 0,
        top: Math.round(slice.startY),
        width: input.width,
        height: Math.min(height, input.height - Math.round(slice.startY)),
      })
      .png()
      .toBuffer();

    const image = await pdf.embedPng(new Uint8Array(sliceBytes));
    const page = pdf.addPage([A4.width, A4.height]);

    const drawWidth = usableWidth;
    const drawHeight = (image.height / image.width) * drawWidth;
    page.drawImage(image, {
      x: MARGIN,
      y: A4.height - MARGIN - drawHeight,
      width: drawWidth,
      height: drawHeight,
    });

    // The footer band, below everything. Nothing above reaches into it.
    //
    // The credits run the full width of the page, at the same reduction as
    // the poster itself — squeezing a 1,500px strip into a corner would make
    // the creators' names unreadable, which is the point of R-1.
    if (creditsImage && credits) {
      let width = usableWidth;
      let height = (credits.height / credits.width) * width;
      const ceiling = FOOTER_HEIGHT - 22;
      if (height > ceiling) {
        width *= ceiling / height;
        height = ceiling;
      }
      page.drawImage(creditsImage, {x: MARGIN, y: MARGIN + 14, width, height});
    }

    page.drawText(`${input.title} · page ${index + 1} of ${plan.length}`, {
      x: MARGIN,
      y: MARGIN,
      size: 8,
      font,
      color: rgb(0.42, 0.42, 0.42),
    });
  }

  return {bytes: await pdf.save(), plan, hasCredits: creditsImage !== null};
}
