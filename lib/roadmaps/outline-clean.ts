import type {OutlineItem} from './outline';
import {BENEFIT_HEADINGS, SECTION_CODE, normalise} from './outline-config';

/**
 * Tidying the concept list after it has been read (owner's review of
 * `EXTRACTED-LISTS.md`).
 *
 * All of this runs **after** the extractor, never inside it. The extractor's
 * job is to report what the poster contains, and its counts are checked
 * against the poster's own header — so anything removed here would make those
 * two disagree and hide a real failure. What the List shows and what the
 * syllabus is seeded from are separate questions, answered here.
 *
 * And none of it touches the map (D-88, R-2).
 */

const key = (label: string): string =>
  normalise(label)
    .toLowerCase()
    .replace(/^(\d+\.\d+(?:\s*[–—-]\s*\d+(?:\.\d+)*)?)\s*/, '')
    .replace(/[.:·—–-]\s*$/, '')
    .trim();

/**
 * Drops what hangs under "Advantages", "Limitations", "Pros and cons".
 *
 * The heading is a real card on the poster and stays. Its children are the
 * bullet points of an argument — "Saves time", "High cost", "Jobs" — and are
 * not concepts anybody is examined on. Left in, they are what a student's
 * syllabus and search results fill up with.
 *
 * The heading keeping its place is the point: a reader still sees that the
 * chapter discusses advantages, and the poster still shows what they are.
 */
export function pruneBenefitChildren(items: readonly OutlineItem[]): OutlineItem[] {
  return items.map((item) => {
    if (BENEFIT_HEADINGS.includes(key(item.label))) return {...item, children: []};
    return {...item, children: pruneBenefitChildren(item.children)};
  });
}

/**
 * Drops a child that repeats its parent's name.
 *
 * A poster often puts a definition card called "Cloud computing" inside the
 * "Cloud computing" branch. On the map that reads naturally — the branch is a
 * region, the card is its opening line. In a syllabus it is a concept whose
 * name is its own chapter, which is not a thing anybody wants to revise.
 *
 * Only for seeding. The List keeps them, because there the card really is on
 * the poster and clicking it goes somewhere.
 */
export function dropSelfNamed(items: readonly OutlineItem[], parentLabel = ''): OutlineItem[] {
  const parent = key(parentLabel);
  return items
    .filter((item) => parent === '' || key(item.label) !== parent)
    .map((item) => ({...item, children: dropSelfNamed(item.children, item.label)}));
}

/**
 * Puts the complete map's section codes onto a chapter's own branches.
 *
 * The complete-syllabus poster numbers everything — "1.1 Web designing" —
 * and the chapter posters do not: Chapter 1 just says "Web designing". The
 * numbering is the syllabus's, not either poster's, so the chapter list can
 * have it by matching on the label.
 *
 * Matched on the label alone, and only where exactly one branch on the
 * complete map has that name. Two branches sharing a name is the one case
 * where a guess would silently put a student's concept under the wrong
 * section, and a missing number is much cheaper than a wrong one.
 */
export function borrowSectionCodes(
  items: readonly OutlineItem[],
  completeMap: readonly OutlineItem[],
): OutlineItem[] {
  const codes = new Map<string, string | null>();

  const collect = (list: readonly OutlineItem[]) => {
    for (const item of list) {
      const code = SECTION_CODE.exec(normalise(item.label))?.[0];
      if (code) {
        const name = key(item.label);
        // A second branch with this name makes the match ambiguous: null
        // means "seen more than once", and nothing borrows it.
        codes.set(name, codes.has(name) ? null : code);
      }
      collect(item.children);
    }
  };
  collect(completeMap);

  const apply = (list: readonly OutlineItem[]): OutlineItem[] =>
    list.map((item) => {
      const children = apply(item.children);
      if (SECTION_CODE.test(normalise(item.label))) return {...item, children};
      const code = codes.get(key(item.label));
      return code
        ? {...item, label: `${code} ${normalise(item.label)}`, children}
        : {...item, children};
    });

  return apply(items);
}
