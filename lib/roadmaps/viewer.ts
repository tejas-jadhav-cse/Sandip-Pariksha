import {getEnv} from '../env';
import {READABLE} from './readable';
import {prisma} from '../prisma';
import {subjectForCourse} from '../structure/subject';
import type {OutlineItem, SearchLine} from './outline';
import type {JumpTarget} from '../../components/roadmaps/RoadmapJumpStrip';
import {borrowSectionCodes} from './outline-clean';
import {sortByCode} from './outline-order';
import {type Blueprint, chapterBoardMarks} from '../engine/blueprint';
import {mintToken} from './token';

/**
 * What a student is given to read a roadmap (M10A §5).
 *
 * Nothing is recorded here. No progress, no "last opened", no marking — the
 * roadmap is a poster on a wall, and reading it leaves no trace. The only
 * state in the viewer is where the student has panned to, and that lives in
 * their browser.
 *
 * The poster itself is served from a different origin behind a short-lived
 * ticket (§6), so the HTML a teacher uploaded — which runs its own scripts —
 * can never reach our cookies or our DOM. This mints that ticket.
 */

export interface RoadmapCard {
  id: string;
  title: string;
  /**
   * What this chapter is worth in the board paper, from the blueprint.
   *
   * Null when the subject has no blueprint, or none for this chapter: a
   * missing number is shown as nothing rather than as a zero, which would
   * read as "this chapter is not examined".
   */
  boardMarks: number | null;
  /** "SCI-3", for the link to this chapter's quick tests. Null for the map. */
  chapterCode: string | null;
  /** Null for the subject's complete-syllabus map, which sorts first. */
  chapterNumber: number | null;
  width: number;
  height: number;
  concepts: number;
  status: string;
}

export interface RoadmapView extends RoadmapCard {
  /** The sandboxed frame's address, ticket included. */
  frameUrl: string;
  outline: OutlineItem[];
  searchText: SearchLine[];
  /** Other roadmaps in the same subject, for the switcher. */
  siblings: RoadmapCard[];
}

function titleOf(chapterNumber: number | null, chapterName: string | null): string {
  if (chapterNumber === null || chapterName === null) return 'Complete syllabus';
  return `Chapter ${chapterNumber} · ${chapterName}`;
}

interface Row {
  id: string;
  status: string;
  width: number;
  height: number;
  outline: unknown;
  chapterId: string | null;
}

type Chapters = Map<string, {number: number; name: string; code: string}>;

interface Marks {
  byChapter: Map<string, number>;
  /** The whole paper, for the complete-syllabus row. */
  paperTotal: number | null;
}

/**
 * What each chapter is worth, read from the subject's blueprint.
 *
 * Never hard-coded (spec §0.3): the marks per chapter are the board's, they
 * differ between Science and Commerce, and they change with a syllabus
 * version. A subject with no blueprint gets no numbers rather than wrong ones.
 */
async function marksFor(subjectId: string): Promise<Marks> {
  const row = await prisma.blueprint.findFirst({
    where: {subjectId},
    orderBy: {updatedAt: 'desc'},
    select: {data: true},
  });
  if (!row) return {byChapter: new Map(), paperTotal: null};

  const blueprint = row.data as unknown as Blueprint;
  const byChapter = new Map<string, number>();
  for (const code of Object.keys(blueprint.matrix ?? {})) {
    byChapter.set(code, chapterBoardMarks(blueprint, code));
  }

  return {byChapter, paperTotal: blueprint.totalMarks ?? null};
}

/**
 * The chapter each roadmap belongs to, looked up separately.
 *
 * `RoadmapAsset.chapterId` is a plain column with no Prisma relation behind
 * it, so there is no `include` to use. Seven rows and one extra query beats
 * declaring a relation the database does not actually have a constraint for.
 */
async function chaptersFor(subjectId: string): Promise<Chapters> {
  const rows = await prisma.chapter.findMany({
    where: {subjectId},
    select: {id: true, number: true, name: true, code: true},
  });
  return new Map(rows.map((row) => [row.id, {number: row.number, name: row.name, code: row.code}]));
}

function toCard(row: Row, chapters: Chapters, marks: Marks): RoadmapCard {
  const chapter = row.chapterId ? (chapters.get(row.chapterId) ?? null) : null;
  return {
    id: row.id,
    title: titleOf(chapter?.number ?? null, chapter?.name ?? null),
    boardMarks: chapter ? (marks.byChapter.get(chapter.code) ?? null) : marks.paperTotal,
    chapterCode: chapter?.code ?? null,
    chapterNumber: chapter?.number ?? null,
    width: row.width,
    height: row.height,
    concepts: Array.isArray(row.outline) ? row.outline.length : 0,
    status: row.status,
  };
}

/**
 * The complete-syllabus map first, then chapters in their syllabus order.
 *
 * Not alphabetical and not by upload date: a student looking for chapter 4
 * expects it fourth, and the overview belongs at the top because that is how
 * the syllabus is shaped.
 */
function inSyllabusOrder<T extends RoadmapCard>(cards: T[]): T[] {
  return [...cards].sort((a, b) => {
    if (a.chapterNumber === null) return -1;
    if (b.chapterNumber === null) return 1;
    return a.chapterNumber - b.chapterNumber;
  });
}

/**
 * The subject a student's course teaches.
 *
 * Keyed on the course **code** because that is what a signed-in user carries
 * (`CurrentUser.student.streamCode`), the same way `studentContextFor`
 * resolves it. Until a student can pick a subject it is the course's first
 * one — the one place that assumption lives is `subjectForCourse`.
 */
async function subjectForStudent(courseCode: string) {
  const course = await prisma.stream.findUnique({where: {code: courseCode}, select: {id: true}});
  return course ? subjectForCourse(course.id) : null;
}

/**
 * The subject's complete-syllabus outline, for borrowing section codes.
 *
 * Empty when there is no complete map yet, which is the ordinary state of a
 * subject whose teacher has only uploaded chapters — nothing borrows, and the
 * chapter lists read exactly as their posters do.
 */
async function completeMapOutline(subjectId: string): Promise<OutlineItem[]> {
  const row = await prisma.roadmapAsset.findFirst({
    where: {subjectId, chapterId: null, ...READABLE},
    select: {outline: true},
  });
  return Array.isArray(row?.outline) ? (row.outline as unknown as OutlineItem[]) : [];
}

/** Every roadmap a student of this course can read. */
export async function roadmapsForCourse(courseCode: string): Promise<RoadmapCard[]> {
  const subject = await subjectForStudent(courseCode);
  if (!subject) return [];

  const rows = await prisma.roadmapAsset.findMany({
    where: {subjectId: subject.id, ...READABLE},
    select: {
      id: true,
      status: true,
      width: true,
      height: true,
      outline: true,
      chapterId: true,
    },
  });

  const [chapters, marks] = await Promise.all([chaptersFor(subject.id), marksFor(subject.id)]);
  return inSyllabusOrder(rows.map((row) => toCard(row, chapters, marks)));
}

export interface RoadmapPreviewCard extends RoadmapCard {
  /** The sandboxed frame's address, for the card's picture of the map's top. */
  previewUrl: string;
}

/**
 * The roadmaps index's cards, each with a ticketed frame address so the card
 * can show the poster's opening view — the same top-of-map, fit-to-width view
 * the viewer starts at. Kept apart from `roadmapsForCourse` so the viewer's
 * sibling switcher does not mint tickets it never uses.
 */
export async function roadmapPreviewsForCourse(courseCode: string): Promise<RoadmapPreviewCard[]> {
  const subject = await subjectForStudent(courseCode);
  if (!subject) return [];

  const rows = await prisma.roadmapAsset.findMany({
    where: {subjectId: subject.id, ...READABLE},
    select: {
      id: true,
      status: true,
      revision: true,
      width: true,
      height: true,
      outline: true,
      entryFile: true,
      chapterId: true,
    },
  });

  const env = getEnv();
  const [chapters, marks] = await Promise.all([chaptersFor(subject.id), marksFor(subject.id)]);
  const cards = rows.map((row) => ({
    ...toCard(row, chapters, marks),
    previewUrl: `${env.ROADMAP_ORIGIN}/r/${row.id}/${row.revision}/${mintToken(env.SESSION_SECRET, row.id, row.revision)}/${row.entryFile}`,
  }));
  return inSyllabusOrder(cards);
}

/**
 * One roadmap, ready to show.
 *
 * Scoped by course rather than looked up by id alone: an id is guessable, and
 * a student of Commerce has no business reading a Science poster even though
 * nothing about it is secret. The rule is the same one every other content
 * query follows (D-89).
 */
export async function roadmapForStudent(
  courseCode: string,
  assetId: string,
): Promise<RoadmapView | null> {
  const subject = await subjectForStudent(courseCode);
  if (!subject) return null;

  const row = await prisma.roadmapAsset.findFirst({
    where: {id: assetId, subjectId: subject.id, ...READABLE},
    select: {
      id: true,
      status: true,
      revision: true,
      width: true,
      height: true,
      outline: true,
      searchText: true,
      entryFile: true,
      chapterId: true,
    },
  });
  if (!row) return null;

  const env = getEnv();
  const token = mintToken(env.SESSION_SECRET, row.id, row.revision);

  const [chapters, marks] = await Promise.all([chaptersFor(subject.id), marksFor(subject.id)]);
  const siblings = (await roadmapsForCourse(courseCode)).filter((card) => card.id !== row.id);

  // The numbering is the syllabus's, and only the complete-syllabus poster
  // carries it: Chapter 1 says "Web designing" where the complete map says
  // "1.1 Web designing". A chapter's list borrows it, then sorts by it.
  const stored = Array.isArray(row.outline) ? (row.outline as unknown as OutlineItem[]) : [];
  const outline = row.chapterId
    ? sortByCode(borrowSectionCodes(stored, await completeMapOutline(subject.id)))
    : stored;

  return {
    ...toCard(row, chapters, marks),
    // The ticket is a path segment so every relative image and font inside
    // the poster inherits it (§6).
    frameUrl: `${env.ROADMAP_ORIGIN}/r/${row.id}/${row.revision}/${token}/${row.entryFile}`,
    outline,
    searchText: Array.isArray(row.searchText) ? (row.searchText as unknown as SearchLine[]) : [],
    siblings,
  };
}

/**
 * The same roadmap, for a teacher checking it before the class sees it.
 *
 * Not scoped by course: a teacher may put up and check any subject's
 * roadmaps (`roadmaps.manage`), and the caller has already proved they hold
 * that. It is otherwise the student's view exactly — a preview showing
 * something else is not a preview.
 */
export async function roadmapForFaculty(assetId: string): Promise<RoadmapView | null> {
  const row = await prisma.roadmapAsset.findFirst({
    where: {id: assetId, ...READABLE},
    select: {subjectId: true},
  });
  if (!row) return null;

  const subject = await prisma.subject.findUnique({
    where: {id: row.subjectId},
    select: {courseId: true},
  });
  if (!subject) return null;

  const course = await prisma.stream.findUnique({
    where: {id: subject.courseId},
    select: {code: true},
  });
  return course ? roadmapForStudent(course.code, assetId) : null;
}

/**
 * Every roadmap of a subject, for the jump strip (M10A polish, item 2).
 *
 * A slot per chapter, not a list of what exists: a chapter with no roadmap
 * appears disabled rather than missing, because the gap is information. A
 * strip that silently skipped chapter 4 would read as a subject with five
 * chapters.
 */
export async function jumpTargets(courseCode: string): Promise<JumpTarget[]> {
  const subject = await subjectForStudent(courseCode);
  if (!subject) return [];

  const [chapters, assets] = await Promise.all([
    prisma.chapter.findMany({
      where: {subjectId: subject.id},
      orderBy: {number: 'asc'},
      select: {id: true, number: true, name: true},
    }),
    prisma.roadmapAsset.findMany({
      where: {subjectId: subject.id, ...READABLE},
      select: {id: true, chapterId: true},
    }),
  ]);

  const assetFor = new Map(assets.map((asset) => [asset.chapterId ?? '', asset.id]));
  const hrefFor = (chapterId: string | null) => {
    const id = assetFor.get(chapterId ?? '');
    return id ? `/s/roadmap/${id}` : null;
  };

  return [
    {chapterNumber: null, title: 'Complete syllabus', href: hrefFor(null)},
    ...chapters.map((chapter) => ({
      chapterNumber: chapter.number,
      title: `Chapter ${chapter.number} · ${chapter.name}`,
      href: hrefFor(chapter.id),
    })),
  ];
}
