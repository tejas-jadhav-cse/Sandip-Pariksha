import type {CompleteNode, CompleteResult} from './extract-complete';
import type {ChapterNode, ChapterResult} from './extract-chapter';

/**
 * Stable keys for progress (R-4).
 *
 * Progress is keyed by a slug path, never by a database id, so that ticking
 * a topic survives the poster being re-uploaded, re-extracted and
 * re-numbered. The path is built from what is printed, which is the only
 * thing that is stable across revisions:
 *
 *   sci/ch1/1-2-forms-in-html5/picker-input-types/datetime-local
 *
 * The same scheme is used for both poster kinds, which is what makes a
 * complete-map leaf and a chapter-poster sub-node line up without anything
 * extra: both end up at the same path when they are the same topic.
 */

const MAX_SEGMENT = 60;

/**
 * NFKD so accented characters fold, "&" spelled out because "and" is what a
 * student would type, everything else collapsed to dashes.
 */
export function slug(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SEGMENT)
    .replace(/-+$/g, '');
}

/** Makes siblings unique in reading order: `-2`, `-3`, … */
function unique(base: string, taken: Set<string>): string {
  if (!taken.has(base)) {
    taken.add(base);
    return base;
  }
  for (let suffix = 2; ; suffix += 1) {
    const candidate = `${base}-${suffix}`;
    if (!taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
  }
}

/** The section segment: its code and its name together, as printed. */
function sectionSegment(code: string | null, label: string): string {
  return slug(code ? `${code} ${label}` : label);
}

export interface KeyedNode {
  index: number;
  key: string;
}

/**
 * Keys for the complete poster.
 *
 * `<stream>/ch<N>/<section>/<group>/<leaf>`. A node under no chapter — the
 * Practicals band, say — is keyed under the chapter slug it does sit in, so
 * it still gets a stable path.
 */
export function keyComplete(result: CompleteResult, streamCode: string): Map<number, string> {
  const byIndex = new Map(result.nodes.map((node) => [node.index, node]));
  const keys = new Map<number, string>();
  const takenPerParent = new Map<string, Set<string>>();

  const stream = slug(streamCode);

  const walk = (node: CompleteNode, prefix: string) => {
    const taken = takenPerParent.get(prefix) ?? new Set<string>();
    takenPerParent.set(prefix, taken);

    const segment =
      node.level === 'SECTION'
        ? sectionSegment(node.sectionCode, stripCode(node.label))
        : slug(node.label);

    const key = `${prefix}/${unique(segment || 'node', taken)}`;
    keys.set(node.index, key);

    for (const childIndex of node.children) {
      const child = byIndex.get(childIndex);
      if (child) walk(child, key);
    }
  };

  for (const chapter of result.nodes.filter((node) => node.level === 'CHAPTER')) {
    const chapterSlug =
      chapter.chapterNumber === null ? slug(chapter.label) : `ch${chapter.chapterNumber}`;
    const prefix = `${stream}/${chapterSlug}`;
    keys.set(chapter.index, prefix);

    for (const childIndex of chapter.children) {
      const child = byIndex.get(childIndex);
      if (child) walk(child, prefix);
    }
  }

  return keys;
}

/**
 * Keys for a chapter poster, in the same scheme.
 *
 * The chapter number comes from outside — a poster knows its sections but
 * not which chapter slot a faculty member filed it under.
 */
export function keyChapter(
  result: ChapterResult,
  streamCode: string,
  chapterNumber: number,
): Map<number, string> {
  const byIndex = new Map(result.nodes.map((node) => [node.index, node]));
  const keys = new Map<number, string>();
  const takenPerParent = new Map<string, Set<string>>();

  const prefix = `${slug(streamCode)}/ch${chapterNumber}`;

  const walk = (node: ChapterNode, parentKey: string) => {
    const taken = takenPerParent.get(parentKey) ?? new Set<string>();
    takenPerParent.set(parentKey, taken);

    const segment =
      node.level === 'SECTION' ? sectionSegment(node.sectionCode, node.label) : slug(node.label);

    const key = `${parentKey}/${unique(segment || 'node', taken)}`;
    keys.set(node.index, key);

    for (const childIndex of node.children) {
      const child = byIndex.get(childIndex);
      if (child) walk(child, key);
    }
  };

  for (const section of result.nodes.filter((node) => node.level === 'SECTION')) {
    walk(section, prefix);
  }

  return keys;
}

/** "1.2 Forms in HTML5" → "Forms in HTML5". */
function stripCode(label: string): string {
  return label.replace(/^\d+\.\d+(?:\s*[–—-]\s*\d+\.\d+)?\s*/, '');
}

export interface OverlapReport {
  /** Keys present in both posters — progress shared without any extra work. */
  shared: string[];
  /** In the complete map but not the chapter poster. */
  completeOnly: string[];
  /** In the chapter poster but not the complete map. */
  chapterOnly: string[];
  /** Of the complete map's keys for this chapter, how many matched. */
  rate: number;
}

/**
 * How well the two posters line up for one chapter (R-4, §6).
 *
 * Both are keyed by what they print, so a leaf on the complete map and a
 * sub-node on the chapter poster land on the same key when they are the same
 * topic — which is what makes ticking one tick the other. The misses are
 * the candidates the review screen offers a fuzzy match for.
 */
export function overlap(
  completeKeys: Iterable<string>,
  chapterKeys: Iterable<string>,
  chapterPrefix: string,
): OverlapReport {
  const inChapter = new Set(chapterKeys);
  const fromComplete = [...completeKeys].filter((key) => key.startsWith(`${chapterPrefix}/`));

  const shared: string[] = [];
  const completeOnly: string[] = [];

  for (const key of fromComplete) {
    if (inChapter.has(key)) shared.push(key);
    else completeOnly.push(key);
  }

  const fromCompleteSet = new Set(fromComplete);
  const chapterOnly = [...inChapter].filter((key) => !fromCompleteSet.has(key));

  return {
    shared,
    completeOnly,
    chapterOnly,
    rate: fromComplete.length === 0 ? 0 : shared.length / fromComplete.length,
  };
}
