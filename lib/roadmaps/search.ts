import {prisma} from '../prisma';
import {READABLE} from './readable';
import type {OutlineItem} from './outline';
import {subjectForCourse} from '../structure/subject';

/**
 * Finding a concept on a roadmap (M10A §7, owner's note).
 *
 * The roadmaps hold the only complete list of what a chapter covers — far
 * more of it than the seeded syllabus does — so a student searching from Home
 * should land on the poster, not be told there is nothing.
 *
 * Searched in memory, over the outline each roadmap already stores. There are
 * seven per subject and a few hundred labels each; a full-text index for that
 * would be a second thing to keep in step with the posters for no gain a
 * student could measure.
 */

export interface RoadmapHit {
  assetId: string;
  /** "Chapter 3 · Advanced JavaScript". */
  roadmapTitle: string;
  chapterNumber: number | null;
  /** The concept's own label, as the poster writes it. */
  label: string;
  /** Where it sits: the branch and topic above it. */
  trail: string[];
  /** Where to look on the poster, in its own pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
}

const LIMIT = 15;

export async function searchRoadmaps(courseCode: string, rawQuery: string): Promise<RoadmapHit[]> {
  const query = rawQuery.trim().toLowerCase();
  if (query.length < 2) return [];

  const course = await prisma.stream.findUnique({
    where: {code: courseCode},
    select: {id: true},
  });
  if (!course) return [];

  const subject = await subjectForCourse(course.id);
  if (!subject) return [];

  const assets = await prisma.roadmapAsset.findMany({
    where: {subjectId: subject.id, ...READABLE},
    select: {id: true, chapterId: true, outline: true},
  });

  const chapters = new Map(
    (
      await prisma.chapter.findMany({
        where: {subjectId: subject.id},
        select: {id: true, number: true, name: true},
      })
    ).map((row) => [row.id, row]),
  );

  const hits: {hit: RoadmapHit; score: number}[] = [];

  for (const asset of assets) {
    if (!Array.isArray(asset.outline)) continue;
    const chapter = asset.chapterId ? chapters.get(asset.chapterId) : null;
    const roadmapTitle = chapter
      ? `Chapter ${chapter.number} · ${chapter.name}`
      : 'Complete syllabus';

    const walk = (items: OutlineItem[], trail: string[]) => {
      for (const item of items) {
        const label = item.label.toLowerCase();
        if (label.includes(query)) {
          hits.push({
            hit: {
              assetId: asset.id,
              roadmapTitle,
              chapterNumber: chapter?.number ?? null,
              label: item.label,
              trail,
              x: item.x,
              y: item.y,
              w: item.w,
              h: item.h,
            },
            // An exact name beats one that merely contains the words, and a
            // chapter's own poster beats the complete map — which repeats
            // everything and would otherwise fill the results.
            score:
              (label === query ? 0 : label.startsWith(query) ? 1 : 2) +
              (chapter ? 0 : 4) +
              trail.length * 0.1,
          });
        }
        walk(item.children, [...trail, item.label]);
      }
    };

    walk(asset.outline as unknown as OutlineItem[], []);
  }

  return hits
    .sort((a, b) => a.score - b.score)
    .slice(0, LIMIT)
    .map((row) => row.hit);
}
