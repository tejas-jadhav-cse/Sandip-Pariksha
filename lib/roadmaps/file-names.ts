/**
 * Reading which chapter a file is for, from its name (M10A §7).
 *
 * Bulk upload is a teacher dragging in the folder they exported, and those
 * files are named after what they are: `XII-Sci-Ch3.html`, `chapter-3.zip`,
 * `Ch 3 roadmap.html`. Anything calling itself complete, whole or the whole
 * syllabus is the subject's overview map.
 *
 * A file this cannot read is **not** guessed at. It comes back unmatched for
 * the teacher to place by hand, because a roadmap filed under the wrong
 * chapter is worse than one not filed at all — nothing says it is wrong, and
 * a student revising chapter 3 gets chapter 5.
 *
 * Its own module, with nothing server-side in it: the upload screen runs this
 * in the browser to sort a drop, and the server runs it to check. One
 * implementation, so the two cannot disagree about where a file goes.
 */

export type FileTarget = {complete: true} | {chapterNumber: number};

const COMPLETE = /\b(complete|whole|full|syllabus|overview)\b/;
const CHAPTER = /(?:^|[^a-z0-9])(?:ch|chap|chapter)[\s._-]*(\d{1,2})(?:[^0-9]|$)/;

export function targetFromFileName(name: string): FileTarget | null {
  const stem = name.replace(/\.[a-z0-9]+$/i, '').toLowerCase();

  if (COMPLETE.test(stem)) return {complete: true};

  const match = CHAPTER.exec(stem);
  if (!match) return null;

  const chapterNumber = Number(match[1]);
  return Number.isInteger(chapterNumber) && chapterNumber > 0 && chapterNumber < 100
    ? {chapterNumber}
    : null;
}
