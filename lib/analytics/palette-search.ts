import {PaperKind, PubStatus} from '@prisma/client';
import type {StudentContext} from '../attempts/context';
import {prisma} from '../prisma';
import {searchRoadmaps} from '../roadmaps/search';
import {searchSyllabus} from './search';

/**
 * The search pop-up's results (v2 §1.2): four groups, top five each, in the
 * owner's order — Roadmaps, Concepts, Questions, Papers.
 *
 * Every group is scoped to the student's own course, subject and active
 * syllabus, as `/s/search` is. Questions are PUBLISHED only: a RESERVED
 * question is held back for a live exam (D-62) and must not turn up in a
 * search box the week before. Nothing is logged (D-104's rule for search).
 */

export const GROUP_LIMIT = 5;

export interface PaletteHit {
  id: string;
  group: 'roadmaps' | 'concepts' | 'questions' | 'papers';
  label: string;
  detail: string;
  href: string;
}

export async function paletteSearch(
  context: StudentContext,
  streamCode: string,
  rawQuery: string,
): Promise<PaletteHit[]> {
  const query = rawQuery.trim().slice(0, 120);
  if (query.length < 2) return [];

  const [roadmaps, syllabus, questions, papers] = await Promise.all([
    searchRoadmaps(streamCode, query),
    searchSyllabus(context, query),
    prisma.question.findMany({
      where: {
        status: PubStatus.PUBLISHED,
        body: {contains: query, mode: 'insensitive'},
        type: {in: ['FIB', 'TF', 'MCQ1', 'MCQ2', 'MCQ3', 'MATCH']},
        concept: {versionId: context.versionId, topic: {chapter: {subjectId: context.subjectId}}},
      },
      take: GROUP_LIMIT,
      orderBy: {updatedAt: 'desc'},
      select: {
        id: true,
        body: true,
        concept: {
          select: {code: true, name: true, topic: {select: {chapter: {select: {code: true}}}}},
        },
      },
    }),
    prisma.paper.findMany({
      where: {
        streamId: context.streamId,
        status: PubStatus.PUBLISHED,
        forUserId: null,
        kind: {in: [PaperKind.MODEL, PaperKind.PYQ, PaperKind.SERIES]},
        title: {contains: query, mode: 'insensitive'},
      },
      take: GROUP_LIMIT,
      orderBy: {createdAt: 'desc'},
      select: {id: true, title: true, kind: true, totalMarks: true},
    }),
  ]);

  const hits: PaletteHit[] = [];

  for (const hit of roadmaps.slice(0, GROUP_LIMIT)) {
    hits.push({
      id: `roadmap:${hit.assetId}:${Math.round(hit.x)}:${Math.round(hit.y)}`,
      group: 'roadmaps',
      label: hit.label,
      detail: [hit.roadmapTitle, ...hit.trail].join(' › '),
      href: `/s/roadmap/${hit.assetId}?x=${Math.round(hit.x)}&y=${Math.round(hit.y)}&w=${Math.round(hit.w)}&h=${Math.round(hit.h)}`,
    });
  }

  for (const concept of syllabus.concepts.slice(0, GROUP_LIMIT)) {
    hits.push({
      id: `concept:${concept.code}`,
      group: 'concepts',
      label: concept.name,
      detail: `${concept.chapterName} · ${concept.topicNumber}`,
      href: `/s/syllabus/${concept.chapterCode}?concept=${concept.code}`,
    });
  }

  for (const question of questions) {
    hits.push({
      id: `question:${question.id}`,
      group: 'questions',
      label: plainBody(question.body),
      detail: question.concept.name,
      href: `/s/syllabus/${question.concept.topic.chapter.code}?concept=${question.concept.code}`,
    });
  }

  for (const paper of papers) {
    hits.push({
      id: `paper:${paper.id}`,
      group: 'papers',
      label: paper.title,
      detail: `${paper.totalMarks} marks`,
      href: paper.kind === PaperKind.SERIES ? '/s/tests?tab=series' : '/s/tests?tab=papers',
    });
  }

  return hits;
}

/** A question body as one line of plain text: no image markup, no "[Sample]". */
export function plainBody(body: string): string {
  return body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/^\[Sample\]\s*/i, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}
