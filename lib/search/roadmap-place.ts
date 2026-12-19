import type {OutlineItem} from '../roadmaps/outline';

/**
 * Where a concept sits on its chapter's roadmap, for the chapter page's
 * "Show on roadmap" (spec §12.2, D-123).
 *
 * The chapter's topics and concepts are read out of that roadmap (D-123), so
 * a concept's name is a poster label with its "3.2" number taken off
 * (lib/roadmaps/seed-syllabus.ts). Matched the same way, case and spacing
 * aside; a concept renamed since (D-123's rename) simply has no place, and
 * the page offers the whole roadmap instead. Pure.
 */

/** A label or name as the seed compares them: no leading "3.2", one space, lower case. */
export function placeKey(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\d+\.\d+(?:\s*[–—-]\s*\d+(?:\.\d+)*)?\s*/, '')
    .trim()
    .toLowerCase();
}

/** Concept code → the roadmap viewer opened at that concept. */
export function conceptPlaces(
  roadmapId: string,
  outline: readonly OutlineItem[],
  concepts: readonly {code: string; name: string}[],
): Record<string, string> {
  const boxes = new Map<string, OutlineItem>();
  const walk = (items: readonly OutlineItem[]) => {
    for (const item of items) {
      const key = placeKey(item.label);
      // The first one wins: a chapter's own branch comes before a repeat of
      // the same words deeper down.
      if (key && !boxes.has(key)) boxes.set(key, item);
      walk(item.children ?? []);
    }
  };
  walk(outline);

  const places: Record<string, string> = {};
  for (const concept of concepts) {
    const box = boxes.get(placeKey(concept.name));
    if (!box || !(box.w > 0 && box.h > 0)) continue;
    places[concept.code] =
      `/s/roadmap/${roadmapId}?x=${Math.round(box.x)}&y=${Math.round(box.y)}` +
      `&w=${Math.round(box.w)}&h=${Math.round(box.h)}`;
  }
  return places;
}
