import {prisma} from '../prisma';
import {subjectForCourse} from '../structure/subject';
import type {OutlineItem} from './outline';
import {readProgressMany} from './progress';

/**
 * What the faculty Roadmaps screen shows (M10A §7).
 *
 * One row per slot rather than one per upload: the subject's complete-syllabus
 * map and then every chapter, whether or not a poster has been put up. A
 * teacher's question is "which chapters still have no roadmap", and a list of
 * what happens to exist cannot answer it.
 */

export type RoadmapRowState = 'EMPTY' | 'PROCESSING' | 'LIVE' | 'FAILED';

export interface RoadmapRow {
  /** Null until something has been uploaded for this slot. */
  assetId: string | null;
  /** Null for the subject's complete-syllabus map, which sorts first. */
  chapterId: string | null;
  chapterNumber: number | null;
  title: string;
  state: RoadmapRowState;
  /**
   * Whether students can read it **now**.
   *
   * Not the same as `state`. A failed replacement leaves the row FAILED with
   * its previous revision whole and still being read (D-93), so a board that
   * showed only the status would tell a teacher their chapter has no roadmap
   * when the class is looking at one.
   */
  isReadable: boolean;
  revision: number;
  width: number;
  height: number;
  concepts: number;
  /** Things worth telling a teacher that are not failures. */
  warnings: string[];
  failReason: string | null;
  /** 0–100 while a render is running, else null. */
  percent: number | null;
  step: string | null;
  updatedAt: string | null;
}

export interface RoadmapBoard {
  subjectId: string;
  subjectName: string;
  courseId: string;
  courseName: string;
  className: string;
  rows: RoadmapRow[];
}

function countConcepts(outline: unknown): number {
  if (!Array.isArray(outline)) return 0;
  const walk = (items: OutlineItem[]): number =>
    items.reduce((sum, item) => sum + 1 + walk(item.children), 0);
  return walk(outline as OutlineItem[]);
}

export async function roadmapBoard(courseId: string): Promise<RoadmapBoard | null> {
  const course = await prisma.stream.findUnique({
    where: {id: courseId},
    select: {id: true, name: true, standard: {select: {number: true}}},
  });
  if (!course) return null;

  const subject = await subjectForCourse(courseId);
  if (!subject) return null;

  const [chapters, assets] = await Promise.all([
    prisma.chapter.findMany({
      where: {subjectId: subject.id},
      orderBy: {number: 'asc'},
      select: {id: true, number: true, name: true},
    }),
    prisma.roadmapAsset.findMany({where: {subjectId: subject.id}}),
  ]);

  const byChapter = new Map(assets.map((asset) => [asset.chapterId ?? '', asset]));
  const live = await readProgressMany(
    assets.filter((asset) => asset.status === 'PROCESSING').map((asset) => asset.id),
  );

  const toRow = (
    chapterId: string | null,
    chapterNumber: number | null,
    title: string,
  ): RoadmapRow => {
    const asset = byChapter.get(chapterId ?? '');
    const progress = asset ? live.get(asset.id) : undefined;

    return {
      assetId: asset?.id ?? null,
      chapterId,
      chapterNumber,
      title,
      state: (asset?.status as RoadmapRowState | undefined) ?? 'EMPTY',
      isReadable: (asset?.revision ?? 0) > 0,
      revision: asset?.revision ?? 0,
      width: asset?.width ?? 0,
      height: asset?.height ?? 0,
      concepts: countConcepts(asset?.outline),
      warnings: asset?.warnings ?? [],
      failReason: asset?.failReason ?? null,
      percent: progress?.percent ?? null,
      step: progress?.step ?? null,
      updatedAt: asset?.updatedAt.toISOString() ?? null,
    };
  };

  return {
    subjectId: subject.id,
    subjectName: subject.name,
    courseId: course.id,
    courseName: course.name,
    className: `${course.standard.number}th`,
    rows: [
      toRow(null, null, 'Complete syllabus'),
      ...chapters.map((chapter) =>
        toRow(chapter.id, chapter.number, `Chapter ${chapter.number} · ${chapter.name}`),
      ),
    ],
  };
}
