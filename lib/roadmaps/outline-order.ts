import type {OutlineItem} from './outline';
import {SECTION_CODE, compareSectionCodes} from './outline-config';

/**
 * Putting the **List** in syllabus order (M10A, owner's note).
 *
 * The poster draws its branches wherever they fit around the spine, so the
 * complete-syllabus map emits 1.2 before 1.1. That is right for the artwork
 * and wrong for a list somebody reads down, so numbered branches are sorted
 * by their code.
 *
 * **Nothing here touches the map** — the map is the uploaded HTML, shown as
 * it is (D-88). This reorders the list and the search index built from it.
 *
 * The hard part is the unnumbered sibling. Chapter 5 of the complete map has
 * nine branches and only six carry codes: "Database connectivity", "Control
 * structures" and "Cookies and sessions" have none, because the poster's
 * author did not give them one. The first version compared those as equal to
 * everything, which is not a valid ordering at all — `sort` is allowed to do
 * whatever it likes with an inconsistent comparator, and it did:
 *
 *     5.1–5.3, 5.6–5.7, 5.8, Database connectivity, 5.4, …, 5.5
 *
 * So an unnumbered branch now **inherits the code of the branch it was drawn
 * after** and sorts just behind it. That is what the poster means by putting
 * it there, the order becomes a total one, and 5.5 stops coming last.
 */

/** Half the children must be numbered before this is a numbered list. */
const ENOUGH = 0.5;

interface Keyed {
  item: OutlineItem;
  /** Its own code, or the one it follows. Null before any coded sibling. */
  code: string | null;
  /** Where the poster drew it, to break every remaining tie. */
  index: number;
}

export function sortByCode(items: readonly OutlineItem[]): OutlineItem[] {
  const sorted = items.map((item) => ({...item, children: sortByCode(item.children)}));

  const coded = sorted.filter((item) => SECTION_CODE.test(item.label));
  if (coded.length < sorted.length * ENOUGH || coded.length < 2) return sorted;

  // Keys are read in the poster's own order, because that is what an
  // unnumbered branch inherits from.
  let running: string | null = null;
  const keyed: Keyed[] = sorted.map((item, index) => {
    const own = SECTION_CODE.exec(item.label)?.[0] ?? null;
    if (own) running = own;
    return {item, code: own ?? running, index};
  });

  return [...keyed]
    .sort((left, right) => {
      // Anything drawn before the first numbered branch stays at the top, in
      // the order the poster drew it: there is nothing to attach it to.
      if (left.code === null || right.code === null) {
        if (left.code === right.code) return left.index - right.index;
        return left.code === null ? -1 : 1;
      }
      const byCode = compareSectionCodes(left.code, right.code);
      // Same code means an unnumbered branch and the one it follows, or two
      // branches sharing a number: the poster's order decides.
      return byCode !== 0 ? byCode : left.index - right.index;
    })
    .map((row) => row.item);
}
