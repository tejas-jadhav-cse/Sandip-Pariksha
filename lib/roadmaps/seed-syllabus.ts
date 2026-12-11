import type {OutlineItem} from './outline';
import {dropSelfNamed, pruneBenefitChildren} from './outline-clean';
import {CONCEPT_SHAPE, SECTION_CODE, normalise} from './outline-config';

/**
 * Turning a roadmap's concept list into syllabus rows (M10A §7A).
 *
 * The posters hold the only complete account of what each chapter covers, so
 * the syllabus is read out of them rather than typed again. A branch becomes
 * a Topic and everything under it a Concept — two levels, because that is
 * what `Topic` and `Concept` are, and a poster's third level is detail of a
 * concept rather than a concept of its own.
 *
 * Pure: it takes an outline and returns rows. Nothing here touches the
 * database, so the diff a teacher is shown before anything is written is
 * produced by the same code that would do the writing.
 */

export interface SeedConcept {
  /** "3.2.1", built from its topic's number. */
  number: string;
  name: string;
}

export interface SeedTopic {
  /** "3.2" — borrowed from the poster where it says, else counted. */
  number: string;
  name: string;
  concepts: SeedConcept[];
}

/** What a roadmap says a chapter contains. */
export function syllabusFromOutline(
  outline: readonly OutlineItem[],
  chapterNumber: number,
): SeedTopic[] {
  const cleaned = dropSelfNamed(pruneBenefitChildren(outline));
  const topics: SeedTopic[] = [];

  for (const branch of cleaned) {
    const name = withoutCode(branch.label);
    if (!looksLikeName(name)) continue;

    // The poster's own number where it has one — "5.1–5.3" keeps its first
    // part, because a topic has one number and a range is the author saying
    // it covers several. Otherwise they are counted in order.
    const stated = SECTION_CODE.exec(normalise(branch.label))?.[0];
    const number = stated
      ? (stated.split(/[–—-]/)[0] ?? '').trim()
      : `${chapterNumber}.${topics.length + 1}`;

    const concepts: SeedConcept[] = [];
    for (const child of branch.children) {
      const childName = withoutCode(child.label);
      if (!looksLikeName(childName)) continue;
      concepts.push({number: `${number}.${concepts.length + 1}`, name: childName});
    }

    topics.push({number, name, concepts});
  }

  return topics;
}

function withoutCode(label: string): string {
  return normalise(label)
    .replace(/^\d+\.\d+(?:\s*[–—-]\s*\d+(?:\.\d+)*)?\s*/, '')
    .trim();
}

/**
 * Whether a label is worth a syllabus row.
 *
 * The same shape test the extractor uses for a concept, applied again here
 * because a branch that is really a sentence — "Read from top to bottom" —
 * is furniture on a poster and nonsense in a syllabus.
 */
function looksLikeName(name: string): boolean {
  if (name.length < CONCEPT_SHAPE.minChars || name.length > CONCEPT_SHAPE.maxChars) return false;
  return name.split(/\s+/).length <= CONCEPT_SHAPE.maxWords;
}

export interface SyllabusDiff {
  topicsAdded: SeedTopic[];
  topicsRenamed: {number: string; from: string; to: string}[];
  /** Topics the syllabus has and the roadmap no longer mentions. */
  topicsOrphaned: {number: string; name: string}[];
  conceptsAdded: {topicNumber: string; concepts: SeedConcept[]}[];
  conceptsOrphaned: {number: string; name: string}[];
}

export interface ExistingTopic {
  number: string;
  name: string;
  concepts: {number: string; name: string}[];
}

/**
 * What re-seeding would change, before it changes anything.
 *
 * A teacher re-uploading a corrected poster must not be made to guess what
 * happens to a chapter their students already have questions and attempts
 * against. So the answer is worked out and shown first, and **nothing is
 * deleted** — what the new poster no longer mentions is reported as orphaned
 * for a human to decide about. A concept carries a question bank and a year
 * of answers; a roadmap is a drawing, and a drawing does not get to delete
 * them.
 */
export function diffSyllabus(
  existing: readonly ExistingTopic[],
  wanted: readonly SeedTopic[],
): SyllabusDiff {
  const byNumber = new Map(existing.map((topic) => [topic.number, topic]));
  const wantedNumbers = new Set(wanted.map((topic) => topic.number));

  const diff: SyllabusDiff = {
    topicsAdded: [],
    topicsRenamed: [],
    topicsOrphaned: [],
    conceptsAdded: [],
    conceptsOrphaned: [],
  };

  for (const topic of wanted) {
    const current = byNumber.get(topic.number);
    if (!current) {
      diff.topicsAdded.push(topic);
      continue;
    }

    if (normalise(current.name).toLowerCase() !== normalise(topic.name).toLowerCase()) {
      diff.topicsRenamed.push({number: topic.number, from: current.name, to: topic.name});
    }

    const have = new Set(current.concepts.map((concept) => concept.name.trim().toLowerCase()));
    const added = topic.concepts.filter((concept) => !have.has(concept.name.trim().toLowerCase()));
    if (added.length > 0) diff.conceptsAdded.push({topicNumber: topic.number, concepts: added});

    const wantedNames = new Set(topic.concepts.map((concept) => concept.name.trim().toLowerCase()));
    for (const concept of current.concepts) {
      if (!wantedNames.has(concept.name.trim().toLowerCase())) {
        diff.conceptsOrphaned.push(concept);
      }
    }
  }

  for (const topic of existing) {
    if (!wantedNumbers.has(topic.number)) {
      diff.topicsOrphaned.push({number: topic.number, name: topic.name});
    }
  }

  return diff;
}

/** Whether a diff would change anything at all. */
export function isEmptyDiff(diff: SyllabusDiff): boolean {
  return (
    diff.topicsAdded.length === 0 &&
    diff.topicsRenamed.length === 0 &&
    diff.conceptsAdded.length === 0
  );
}
