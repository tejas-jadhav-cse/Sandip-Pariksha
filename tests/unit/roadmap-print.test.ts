import {describe, expect, it} from 'vitest';
import type {Box} from '../../lib/roadmaps/outline';
import {type PagePlan, planPages, splitCards} from '../../lib/roadmaps/print';

/**
 * Where a printed roadmap may be cut (M10A §10, owner's note).
 *
 * The rule is one sentence: a page break may not pass through a card. Half a
 * definition at the foot of page 3 and the other half at the top of page 4 is
 * worse than a page that ends early, so a short page is always the right
 * answer — except for a card taller than a page, which has nowhere to go and
 * is cut with a repeated strip.
 */

const box = (y: number, h: number, x = 0, w = 100): Box => ({x, y, w, h});

/** Every card must sit inside one page, or be on a page marked forced. */
const split = (boxes: readonly Box[], pages: PagePlan[]): Box[] => splitCards(boxes, pages);

describe('planPages', () => {
  it('fills a page and breaks at the gap before it runs out', () => {
    // Rows of cards 90 tall with 10 of air, on a page that fits 250.
    const boxes = [box(0, 90), box(100, 90), box(200, 90), box(300, 90)];
    const pages = planPages(boxes, 390, {sliceHeight: 250, overlap: 20});

    // The first page ends inside the air between the second card and the
    // third — not at 250, which would slice the third in half.
    //
    // Which row in that gap is a detail, so this asserts the rule rather than
    // the number: the cut is in the gap, it is as full as the gap allows, and
    // nothing is cut.
    expect(pages[0]!.startY).toBe(0);
    expect(pages[0]!.endY).toBeGreaterThanOrEqual(190);
    expect(pages[0]!.endY).toBeLessThanOrEqual(200);
    expect(pages[0]!.forced).toBe(false);
    expect(split(boxes, pages)).toEqual([]);
  });

  it('never cuts through a card', () => {
    const boxes: Box[] = [];
    for (let i = 0; i < 40; i += 1) boxes.push(box(i * 120, 100));
    const pages = planPages(boxes, 40 * 120, {sliceHeight: 500, overlap: 20});

    expect(pages.length).toBeGreaterThan(5);
    expect(split(boxes, pages)).toEqual([]);
  });

  it('covers the whole poster with no gaps between pages', () => {
    const boxes = [box(0, 80), box(100, 80), box(220, 80)];
    const pages = planPages(boxes, 400, {sliceHeight: 200, overlap: 20});

    expect(pages[0]!.startY).toBe(0);
    expect(pages.at(-1)!.endY).toBe(400);
    for (let i = 1; i < pages.length; i += 1) {
      expect(pages[i]!.startY, 'no row is skipped between pages').toBeLessThanOrEqual(
        pages[i - 1]!.endY,
      );
    }
  });

  it('repeats a crossed card whole on the next page', () => {
    // Two columns overlapping all the way down, so there is no row free of
    // cards anywhere: the cut has to cross one. The card it crosses must
    // then appear whole on the following page rather than in two halves.
    const boxes = [
      box(0, 400, 0),
      box(350, 400, 0),
      box(200, 400, 500),
      box(550, 400, 500),
      box(700, 400, 0),
    ];
    const pages = planPages(boxes, 1100, {sliceHeight: 500, overlap: 30});

    expect(pages.some((page) => page.forced)).toBe(true);
    expect(split(boxes, pages)).toEqual([]);
  });

  it('cuts inside a card that is taller than a page, and repeats a strip', () => {
    // One 700-tall card on a 300 page: there is nowhere good to cut.
    const boxes = [box(0, 700)];
    const pages = planPages(boxes, 700, {sliceHeight: 300, overlap: 30});

    expect(pages.some((page) => page.forced)).toBe(true);
    // The overlap means each page starts before the last one ended.
    expect(pages[1]!.startY).toBeLessThan(pages[0]!.endY);
    expect(pages.at(-1)!.endY).toBe(700);
  });

  it('keeps cards side by side on the same page', () => {
    // Two columns at the same height must not be separated.
    const boxes = [box(0, 200, 0), box(0, 200, 400), box(260, 100, 0)];
    const pages = planPages(boxes, 360, {sliceHeight: 240, overlap: 20});
    expect(split(boxes, pages)).toEqual([]);
  });

  it('is one page when everything fits', () => {
    const boxes = [box(0, 90), box(100, 90)];
    expect(planPages(boxes, 200, {sliceHeight: 400, overlap: 20})).toEqual([
      {startY: 0, endY: 200, forced: false},
    ]);
  });

  it('copes with a poster that has no cards at all', () => {
    const pages = planPages([], 900, {sliceHeight: 400, overlap: 20});
    expect(pages.at(-1)!.endY).toBe(900);
    expect(pages.every((page) => !page.forced)).toBe(true);
  });

  it('returns nothing for an empty poster', () => {
    expect(planPages([], 0, {sliceHeight: 400, overlap: 20})).toEqual([]);
  });
});
