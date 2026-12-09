import {ContentSlot} from '@prisma/client';

/**
 * Content slots and the file names the bulk upload answers to (spec §13.4).
 *
 * Pure, so the ZIP parser, the slot pickers and the unit tests all read the
 * same table. A slot is not a row in the database: every chapter has three and
 * every concept has three, always, and a slot is "filled" when a `ContentItem`
 * points at it. That is what lets the content manager show a complete grid of
 * what is missing rather than only what exists.
 */

export const CHAPTER_SLOTS = [
  ContentSlot.CHAPTER_MINDMAP,
  ContentSlot.CHAPTER_NOTES,
  ContentSlot.CHAPTER_PRACTICAL,
] as const;

export const CONCEPT_SLOTS = [
  ContentSlot.CONCEPT_MINDMAP,
  ContentSlot.CONCEPT_EXPLANATION,
  ContentSlot.CONCEPT_EXTRA,
] as const;

export type SlotOwner = 'chapter' | 'concept';

export function ownerOfSlot(slot: ContentSlot): SlotOwner {
  return (CHAPTER_SLOTS as readonly ContentSlot[]).includes(slot) ? 'chapter' : 'concept';
}

/**
 * The file-name suffix for each slot (spec §13.4).
 *
 * `SCI-3_chapter-notes.pdf` · `SCI-3.2.1_explanation.pdf`. Chapter slots carry
 * the `chapter-` prefix because the spec's examples do, and because it keeps a
 * folder of mixed files readable at a glance.
 */
const SUFFIXES: Record<ContentSlot, string> = {
  [ContentSlot.CHAPTER_MINDMAP]: 'chapter-mindmap',
  [ContentSlot.CHAPTER_NOTES]: 'chapter-notes',
  [ContentSlot.CHAPTER_PRACTICAL]: 'chapter-practical',
  [ContentSlot.CONCEPT_MINDMAP]: 'mindmap',
  [ContentSlot.CONCEPT_EXPLANATION]: 'explanation',
  [ContentSlot.CONCEPT_EXTRA]: 'extra',
};

/** Alternative spellings a teacher might name a file, per slot. */
const SUFFIX_ALIASES: Record<string, ContentSlot> = {
  'chapter-mindmap': ContentSlot.CHAPTER_MINDMAP,
  'chapter-mind-map': ContentSlot.CHAPTER_MINDMAP,
  'chapter-map': ContentSlot.CHAPTER_MINDMAP,
  'chapter-notes': ContentSlot.CHAPTER_NOTES,
  'chapter-note': ContentSlot.CHAPTER_NOTES,
  notes: ContentSlot.CHAPTER_NOTES,
  'quick-notes': ContentSlot.CHAPTER_NOTES,
  'chapter-practical': ContentSlot.CHAPTER_PRACTICAL,
  practical: ContentSlot.CHAPTER_PRACTICAL,
  practicals: ContentSlot.CHAPTER_PRACTICAL,
  mindmap: ContentSlot.CONCEPT_MINDMAP,
  'mind-map': ContentSlot.CONCEPT_MINDMAP,
  map: ContentSlot.CONCEPT_MINDMAP,
  explanation: ContentSlot.CONCEPT_EXPLANATION,
  explain: ContentSlot.CONCEPT_EXPLANATION,
  notes_concept: ContentSlot.CONCEPT_EXPLANATION,
  extra: ContentSlot.CONCEPT_EXTRA,
  'extra-reading': ContentSlot.CONCEPT_EXTRA,
  more: ContentSlot.CONCEPT_EXTRA,
};

export function slotSuffix(slot: ContentSlot): string {
  return SUFFIXES[slot];
}

/** `SCI-3` + CHAPTER_NOTES + `.pdf` → `SCI-3_chapter-notes.pdf` (spec §13.4). */
export function fileNameForSlot(code: string, slot: ContentSlot, extension: string): string {
  const dot = extension.startsWith('.') ? extension : `.${extension}`;
  return `${code}_${SUFFIXES[slot]}${dot.toLowerCase()}`;
}

// ---------------------------------------------------------------------------
// Accepted files
// ---------------------------------------------------------------------------

/** PDF, PNG and JPG (spec §13.4). */
export const ACCEPTED_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

/** 25 MB per file (spec §13.4). */
export const MAX_CONTENT_BYTES = 25 * 1024 * 1024;

export function extensionOf(fileName: string): string {
  const at = fileName.lastIndexOf('.');
  return at === -1 ? '' : fileName.slice(at).toLowerCase();
}

export function mimeForFile(fileName: string): string | null {
  return ACCEPTED_MIME[extensionOf(fileName)] ?? null;
}

// ---------------------------------------------------------------------------
// Bulk ZIP
// ---------------------------------------------------------------------------

export interface ParsedContentName {
  /** `SCI-3` or `SCI-3.2.1`. */
  code: string;
  slot: ContentSlot;
  owner: SlotOwner;
  mime: string;
}

export type ContentNameProblem =
  'not-accepted-type' | 'no-separator' | 'unknown-slot' | 'slot-wrong-level';

/**
 * Reads `SCI-3.2.1_explanation.pdf` back into a code and a slot.
 *
 * The code may contain dots and the suffix may contain dashes, so the split is
 * on the LAST underscore: `SCI-3_chapter-notes.pdf` has one underscore, but a
 * teacher who names a file `SCI-3_v2_chapter-notes.pdf` should still land in
 * the notes slot rather than be refused.
 *
 * `slot-wrong-level` is the interesting refusal: a chapter slot named against
 * a concept code (`SCI-3.2.1_chapter-notes.pdf`) is a mistake that would
 * otherwise file notes somewhere nobody looks.
 */
export function parseContentFileName(
  fileName: string,
): {ok: true; value: ParsedContentName} | {ok: false; problem: ContentNameProblem} {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const mime = mimeForFile(base);
  if (!mime) return {ok: false, problem: 'not-accepted-type'};

  const withoutExtension = base.slice(0, base.length - extensionOf(base).length);
  const at = withoutExtension.lastIndexOf('_');
  if (at <= 0 || at === withoutExtension.length - 1) {
    return {ok: false, problem: 'no-separator'};
  }

  const code = withoutExtension.slice(0, at).trim();
  const suffix = withoutExtension
    .slice(at + 1)
    .trim()
    .toLowerCase();

  const slot = SUFFIX_ALIASES[suffix];
  if (!slot) return {ok: false, problem: 'unknown-slot'};

  const owner = ownerOfSlot(slot);
  // A chapter code is `SCI-3`; a concept code carries the dotted number.
  const looksLikeConcept = code.includes('.');
  if ((owner === 'concept') !== looksLikeConcept) {
    return {ok: false, problem: 'slot-wrong-level'};
  }

  return {ok: true, value: {code, slot, owner, mime}};
}

/**
 * macOS and Windows both add files nobody asked for when zipping a folder.
 * Skipping them quietly keeps the upload report about the teacher's files.
 */
export function isIgnorableZipEntry(path: string): boolean {
  const base = path.split(/[\\/]/).pop() ?? path;
  return (
    path.startsWith('__MACOSX/') ||
    base.startsWith('.') ||
    base.toLowerCase() === 'thumbs.db' ||
    path.endsWith('/')
  );
}
