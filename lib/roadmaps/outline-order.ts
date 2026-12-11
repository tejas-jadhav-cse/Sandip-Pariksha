import {SECTION_CODE, compareSectionCodes} from './outline-config';
import type {OutlineItem} from './outline';

/**
 * Putting the **List** in syllabus order (M10A, owner's note).
 *
 * The poster draws its branches wherever they fit around the spine, so the
 * complete-syllabus map emits 1.2 before 1.1. That is right for the artwork
 * and wrong for a list somebody reads down, so numbered branches are sorted
 * by their code.
 *
 * Only where the children actually carry codes, and only among those
 * children: inside a section the poster's own order is the author's and is
 * left alone. **Nothing here touches the map** — the map is the uploaded
 * HTML, shown as it is (D-88). This reorders the list and the search index
 * built from it, nothing else.
 */

/** Half the children must be numbered before this is a numbered list. */
const ENOUGH = 0.5;

export function sortByCode(items: readonly OutlineItem[]): OutlineItem[] {
  const sortedChildren = items.map((item) => ({...item, children: sortByCode(item.children)}));

  const coded = sortedChildren.filter((item) => SECTION_CODE.test(item.label));
  if (coded.length < sortedChildren.length * ENOUGH || coded.length < 2) {
    return sortedChildren;
  }

  // A stable sort, so an unnumbered branch keeps its place relative to the
  // numbered one it was drawn beside rather than being swept to one end.
  return [...sortedChildren].sort((left, right) => {
    const a = SECTION_CODE.exec(left.label)?.[0];
    const b = SECTION_CODE.exec(right.label)?.[0];
    if (!a || !b) return 0;
    return compareSectionCodes(a, b);
  });
}
