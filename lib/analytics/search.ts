import {PubStatus} from '@prisma/client';
import {prisma} from '../prisma';
import type {StudentContext} from '../attempts/context';

/**
 * Topic search (spec §12.2 `/s/search?q=`, design/SearchMobile.dc.html).
 *
 * Phase 1 is names and summaries, which is what §3.1 scopes it to; full-text
 * inside uploaded PDFs is Phase 2. Content already carries `extractedText`
 * from M4's worker, so notes are matched on their titles here and the deeper
 * search is a widening of the same query later, not a rewrite.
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

export interface NoteHit {
  id: string;
  title: string;
  chapterCode: string | null;
  conceptCode: string | null;
  mime: string;
}

export interface SearchResults {
  query: string;
  concepts: ConceptHit[];
  notes: NoteHit[];
  total: number;
}

const LIMIT = 20;

export async function searchSyllabus(
  context: StudentContext,
  rawQuery: string,
): Promise<SearchResults> {
  const query = rawQuery.trim().slice(0, 120);
  if (query.length < 2) return {query, concepts: [], notes: [], total: 0};

  const where = {
    topic: {chapter: {versionId: context.versionId, streamId: context.streamId}},
  } as const;

  const [concepts, notes] = await Promise.all([
    prisma.concept.findMany({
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
    }),
    prisma.contentItem.findMany({
      where: {
        // Only what a student may actually open.
        status: PubStatus.PUBLISHED,
        title: {contains: query, mode: 'insensitive'},
        OR: [
          {chapter: {versionId: context.versionId, streamId: context.streamId}},
          {
            concept: {
              topic: {chapter: {versionId: context.versionId, streamId: context.streamId}},
            },
          },
        ],
      },
      take: LIMIT,
      orderBy: {updatedAt: 'desc'},
      select: {
        id: true,
        title: true,
        mime: true,
        chapter: {select: {code: true}},
        concept: {select: {code: true, topic: {select: {chapter: {select: {code: true}}}}}},
      },
    }),
  ]);

  const conceptHits: ConceptHit[] = concepts.map((concept) => ({
    code: concept.code,
    name: concept.name,
    summary: concept.summary,
    chapterCode: concept.topic.chapter.code,
    chapterName: concept.topic.chapter.name,
    topicNumber: concept.topic.number,
  }));

  const noteHits: NoteHit[] = notes.map((note) => ({
    id: note.id,
    title: note.title,
    chapterCode: note.chapter?.code ?? note.concept?.topic.chapter.code ?? null,
    conceptCode: note.concept?.code ?? null,
    mime: note.mime,
  }));

  return {
    query,
    concepts: conceptHits,
    notes: noteHits,
    total: conceptHits.length + noteHits.length,
  };
}
