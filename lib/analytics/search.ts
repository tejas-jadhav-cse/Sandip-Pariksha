import {prisma} from '../prisma';
import type {StudentContext} from '../attempts/context';

/**
 * Topic search (spec §12.2 `/s/search?q=`, design/SearchMobile.dc.html).
 *
 * Names and summaries of concepts. There are no uploaded notes to search any
 * more: a chapter's study material is its roadmap (D-123), which has its own
 * search beside this one.
 *
 * Scoped to the student's own stream and active syllabus version. A Commerce
 * student searching "JavaScript" should find nothing rather than six Science
 * concepts they are not sitting an exam on.
 */

export interface ConceptHit {
  code: string;
  name: string;
  summary: string | null;
  chapterCode: string;
  chapterName: string;
  topicNumber: string;
}

export interface SearchResults {
  query: string;
  concepts: ConceptHit[];
  total: number;
}

const LIMIT = 20;

export async function searchSyllabus(
  context: StudentContext,
  rawQuery: string,
): Promise<SearchResults> {
  const query = rawQuery.trim().slice(0, 120);
  if (query.length < 2) return {query, concepts: [], total: 0};

  const where = {
    topic: {chapter: {versionId: context.versionId, streamId: context.streamId}},
  } as const;

  const concepts = await prisma.concept.findMany({
    where: {
      ...where,
      OR: [
        {name: {contains: query, mode: 'insensitive'}},
        {summary: {contains: query, mode: 'insensitive'}},
        {code: {contains: query, mode: 'insensitive'}},
      ],
    },
    take: LIMIT,
    orderBy: {number: 'asc'},
    select: {
      code: true,
      name: true,
      summary: true,
      topic: {
        select: {number: true, chapter: {select: {code: true, name: true}}},
      },
    },
  });

  const conceptHits: ConceptHit[] = concepts.map((concept) => ({
    code: concept.code,
    name: concept.name,
    summary: concept.summary,
    chapterCode: concept.topic.chapter.code,
    chapterName: concept.topic.chapter.name,
    topicNumber: concept.topic.number,
  }));

  return {
    query,
    concepts: conceptHits,
    total: conceptHits.length,
  };
}
