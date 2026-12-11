import {notFound} from 'next/navigation';
import {ChapterRoadmapScreen} from '@/components/roadmaps/ChapterRoadmapScreen';
import type {ChapterScreenView, NodeStatusCode} from '@/components/roadmaps/types';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {requireUser} from '@/lib/auth/current-user';
import {chapterRoadmap} from '@/lib/roadmaps/chapter';

/**
 * One chapter's poster (M10A §7.3).
 *
 * The chapter is looked up inside the student's own stream rather than by id
 * across the database, as everywhere else: a Commerce student asking for
 * chapter 3 gets Commerce's chapter 3, and the routes that serve the tiles
 * check the same thing again (`lib/roadmaps/access.ts`).
 */
export default async function ChapterRoadmapPage({params}: {params: Promise<{chapterNo: string}>}) {
  const user = await requireUser();
  const student = user.student;
  const {chapterNo} = await params;

  if (!student || !student.standardIsLive) {
    return <ComingSoon standardNumber={student?.standardNumber ?? 11} />;
  }

  const number = Number(chapterNo);
  if (!Number.isInteger(number) || number < 1) notFound();

  const roadmap = await chapterRoadmap(user, number);
  if (!roadmap) notFound();

  const view: ChapterScreenView = {
    chapterNumber: roadmap.chapterNumber,
    chapterName: roadmap.chapterName,
    chapterCode: roadmap.chapterCode,
    boardMarks: roadmap.boardMarks,
    documentId: roadmap.documentId,
    title: roadmap.title,
    width: roadmap.width,
    height: roadmap.height,
    creditsText: roadmap.creditsText,
    counts: roadmap.counts,
    nodes: roadmap.nodes,
    callouts: roadmap.callouts,
    regions: roadmap.regions,
    statuses: roadmap.statuses as Record<string, NodeStatusCode>,
    totals: roadmap.totals,
  };

  return <ChapterRoadmapScreen view={view} />;
}
