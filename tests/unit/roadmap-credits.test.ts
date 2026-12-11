import {describe, expect, it} from 'vitest';
import {
  type Box,
  type ChapterCard,
  clipFromCredits,
  planRevision,
} from '../../lib/roadmaps/chapter';
import {EMPTY_TOTALS, percentOf} from '../../lib/roadmaps/progress';

/**
 * R-1 and the revision plan.
 *
 * The credits rule is the one thing in this whole feature that is not a
 * judgement call: nothing may ever cover the footer naming the people who
 * made the poster. It is tested as a rule rather than trusted to a careful
 * component.
 */

const CREDITS: Box = {x: 1481, y: 7842, w: 138, h: 26};

describe('clipFromCredits', () => {
  it('leaves a box that is nowhere near the credits alone', () => {
    const box = {x: 100, y: 200, w: 300, h: 120};
    expect(clipFromCredits(box, CREDITS)).toEqual(box);
  });

  it('leaves a box that is beside the credits alone', () => {
    // Same band, different column.
    const box = {x: 100, y: 7830, w: 300, h: 60};
    expect(clipFromCredits(box, CREDITS)).toEqual(box);
  });

  it('cuts a card short above the credits rather than covering them', () => {
    const box = {x: 1450, y: 7700, w: 200, h: 200};
    const clipped = clipFromCredits(box, CREDITS)!;
    expect(clipped.y + clipped.h).toBeLessThanOrEqual(CREDITS.y);
  });

  it('pushes a card below the credits when that is where the room is', () => {
    const box = {x: 1450, y: 7850, w: 200, h: 200};
    const clipped = clipFromCredits(box, CREDITS)!;
    expect(clipped.y).toBeGreaterThanOrEqual(CREDITS.y + CREDITS.h);
  });

  it('drops a box that sits entirely on the credits', () => {
    expect(clipFromCredits({x: 1490, y: 7845, w: 100, h: 18}, CREDITS)).toBeNull();
  });

  it('never returns anything that overlaps the credits', () => {
    // A sweep across the footer band, which is where this can go wrong.
    for (let x = 1300; x <= 1700; x += 37) {
      for (let y = 7700; y <= 7900; y += 23) {
        const clipped = clipFromCredits({x, y, w: 180, h: 120}, CREDITS);
        if (!clipped) continue;
        const overlaps =
          clipped.x < CREDITS.x + CREDITS.w &&
          CREDITS.x < clipped.x + clipped.w &&
          clipped.y < CREDITS.y + CREDITS.h &&
          CREDITS.y < clipped.y + clipped.h;
        expect(overlaps, `box at ${x},${y} still covers the credits`).toBe(false);
      }
    }
  });
});

function card(number: number, boardMarks: number, done: number, leaves: number): ChapterCard {
  return {
    number,
    name: `Chapter ${number}`,
    boardMarks,
    documentId: 'doc',
    revision: 1,
    counts: null,
    creditsText: null,
    totals: {...EMPTY_TOTALS, leaves, done, percent: percentOf(done, leaves, 0)},
    continueKey: null,
    firstUnfinishedKey: `sci/ch${number}/first`,
    firstUnfinishedLabel: 'First branch',
  };
}

describe('planRevision', () => {
  it('picks the chapter that stands to cost the most, not the least finished', () => {
    // Twenty marks half done is worth ten; ten marks untouched is worth ten
    // too — but fifteen marks a fifth done is worth twelve, and wins.
    const plan = planRevision([card(1, 20, 5, 10), card(2, 10, 0, 10), card(3, 15, 2, 10)]);
    expect(plan?.number).toBe(3);
  });

  it('breaks a tie towards the chapter that is further behind', () => {
    const plan = planRevision([card(1, 20, 5, 10), card(2, 10, 0, 10)]);
    expect(plan?.number).toBe(2);
  });

  it('skips a chapter that is finished', () => {
    const plan = planRevision([card(1, 20, 10, 10), card(2, 10, 3, 10)]);
    expect(plan?.number).toBe(2);
  });

  it('skips a chapter with no roadmap behind it', () => {
    const plan = planRevision([card(1, 20, 0, 0), card(2, 10, 3, 10)]);
    expect(plan?.number).toBe(2);
  });

  it('says where to start', () => {
    expect(planRevision([card(4, 10, 0, 10)])).toMatchObject({
      number: 4,
      startKey: 'sci/ch4/first',
      startLabel: 'First branch',
    });
  });

  it('has nothing to suggest when everything is done', () => {
    expect(planRevision([card(1, 20, 10, 10)])).toBeNull();
    expect(planRevision([])).toBeNull();
  });
});
