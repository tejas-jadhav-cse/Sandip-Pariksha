import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {
  contains,
  intersects,
  parseDeclaredCounts,
  type PosterSnapshot,
} from '../../lib/roadmaps/types';

/**
 * What a rendered poster must look like before anything is built on it
 * (D-75).
 *
 * These run against saved snapshots, not a browser: `lib/roadmaps/render.ts`
 * is the one impure step and it has already run, into
 * `fixtures/roadmaps/snapshots/`. Regenerate them with `.snapshot.mts` when a
 * poster changes.
 *
 * The credits assertions are the important ones. R-1 says nothing may ever
 * cover the creators' footer, and every guarantee downstream rests on the
 * box being right — which it was not at first: "Balbharati" also appears in a
 * mid-page source line, and the first version produced a credits box six
 * thousand pixels tall that would have protected most of the poster.
 */

function load(name: string): PosterSnapshot {
  return JSON.parse(
    readFileSync(`fixtures/roadmaps/snapshots/${name}.json`, 'utf8'),
  ) as PosterSnapshot;
}

const ch1 = load('ch1');
const complete = load('complete');

describe('a rendered chapter poster', () => {
  it('is the size the poster itself declares', () => {
    // Pinned, not whatever window it opened in: these posters are fluid, and
    // a hotspot has to land on the same pixels next revision as this one.
    expect(ch1.width).toBe(1645);
    expect(ch1.height).toBe(7900);
  });

  it('states its own structure in its header', () => {
    expect(ch1.header).toBe('9 branches · 37 topics · 96 sub-nodes');
    expect(parseDeclaredCounts(ch1.header)).toEqual({branches: 9, topics: 37, subNodes: 96});
  });

  it('has cards, connectors and text to work with', () => {
    expect(ch1.cards.length).toBeGreaterThan(150);
    expect(ch1.edges.length).toBeGreaterThan(150);
    expect(ch1.lines.length).toBeGreaterThan(400);
  });

  it('gives every card a real box inside the page', () => {
    for (const card of ch1.cards) {
      expect(card.box.w).toBeGreaterThan(0);
      expect(card.box.h).toBeGreaterThan(0);
      expect(card.box.x).toBeGreaterThanOrEqual(-1);
      expect(card.box.y).toBeGreaterThanOrEqual(-1);
      expect(card.box.x + card.box.w).toBeLessThanOrEqual(ch1.width + 1);
      expect(card.box.y + card.box.h).toBeLessThanOrEqual(ch1.height + 1);
    }
  });

  it('tells each level apart by how it is drawn', () => {
    // A topic card is white with a 2px accent border; a sub-node is filled
    // lilac with a 1px one. That is the level, stated rather than guessed.
    const signatures = new Set(ch1.cards.map((card) => card.style.key));
    expect(signatures.size).toBeGreaterThan(4);

    const topicLike = ch1.cards.filter((card) => card.style.borderWidth >= 2);
    const subNodeLike = ch1.cards.filter(
      (card) => card.style.borderWidth === 1 && card.style.background !== 'rgb(255, 255, 255)',
    );
    expect(topicLike.length).toBeGreaterThan(0);
    expect(subNodeLike.length).toBeGreaterThan(20);
  });

  it('carries the content the posters are made of', () => {
    const text = ch1.cards.map((card) => card.text).join('\n');
    expect(text).toContain('Picker input types');
    expect(text).toContain('datetime-local');
  });
});

describe('the complete-syllabus poster', () => {
  it('is the size it declares, and much wider than a chapter', () => {
    expect(complete.width).toBe(2089);
    expect(complete.height).toBe(7899);
  });

  it('has a card per node and a connector per edge', () => {
    expect(complete.cards.length).toBeGreaterThan(500);
    expect(complete.edges.length).toBeGreaterThan(500);
  });

  it('draws leaves and groups differently', () => {
    const byStyle = new Map<string, number>();
    for (const card of complete.cards) {
      byStyle.set(card.style.key, (byStyle.get(card.style.key) ?? 0) + 1);
    }
    const biggest = [...byStyle.values()].sort((a, b) => b - a);
    // The leaf style is far and away the most common; the group styles come
    // next, one per chapter accent colour.
    expect(biggest[0]).toBeGreaterThan(300);
    expect(byStyle.size).toBeGreaterThan(6);
  });
});

describe('the creators’ credits (R-1)', () => {
  for (const [name, snapshot] of [
    ['chapter', ch1],
    ['complete', complete],
  ] as const) {
    it(`sits in the footer of the ${name} poster, not across it`, () => {
      const box = snapshot.creditsBox;
      expect(box).not.toBeNull();

      // Within the last 150px of the page…
      const fromBottom = snapshot.height - (box!.y + box!.h);
      expect(fromBottom).toBeGreaterThanOrEqual(0);
      expect(fromBottom).toBeLessThan(150);

      // …and a footer's worth of it, not a chapter's. This is the assertion
      // that would have caught the mid-page "Balbharati" match.
      expect(box!.h / snapshot.height).toBeLessThan(0.05);
      expect(box!.w).toBeGreaterThan(50);
    });

    it(`names both creators on the ${name} poster`, () => {
      expect(snapshot.creditsText).toContain('Tejas Jadhav');
      expect(snapshot.creditsText).toContain('Sai Kannadkar');
    });

    it(`has cards that do not already sit on the ${name} credits`, () => {
      // Nothing we draw later may cover the footer. Nothing the poster draws
      // does either, so an overlay derived from a card box is safe by
      // construction — and this is what notices if that stops being true.
      const offenders = snapshot.cards.filter((card) => intersects(card.box, snapshot.creditsBox!));
      expect(offenders.map((card) => card.text.slice(0, 40))).toEqual([]);
    });
  }
});

describe('the box helpers the overlays rely on', () => {
  it('spots an overlap', () => {
    expect(intersects({x: 0, y: 0, w: 10, h: 10}, {x: 5, y: 5, w: 10, h: 10})).toBe(true);
    expect(intersects({x: 0, y: 0, w: 10, h: 10}, {x: 10, y: 0, w: 10, h: 10})).toBe(false);
  });

  it('knows when one box is inside another', () => {
    expect(contains({x: 0, y: 0, w: 10, h: 10}, {x: 2, y: 2, w: 4, h: 4})).toBe(true);
    expect(contains({x: 0, y: 0, w: 10, h: 10}, {x: 8, y: 8, w: 4, h: 4})).toBe(false);
    expect(contains({x: 0, y: 0, w: 10, h: 10}, {x: 8, y: 8, w: 4, h: 4}, 2)).toBe(true);
  });
});

describe('the declared-counts parser', () => {
  it('reads the header the posters print', () => {
    expect(parseDeclaredCounts('9 branches · 37 topics · 96 sub-nodes')).toEqual({
      branches: 9,
      topics: 37,
      subNodes: 96,
    });
  });

  it('copes with the separators and spellings a poster might use', () => {
    expect(parseDeclaredCounts('1 branch • 2 topics • 3 subnodes')).toEqual({
      branches: 1,
      topics: 2,
      subNodes: 3,
    });
  });

  it('says nothing rather than guessing', () => {
    expect(parseDeclaredCounts(null)).toBeNull();
    expect(parseDeclaredCounts('Chapter 1 · Advanced Web Designing')).toBeNull();
  });
});
