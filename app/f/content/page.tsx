import {type ContentSlot, type PubStatus} from '@prisma/client';
import {ContentManagerScreen} from '@/components/content/ContentManagerScreen';
import type {
  ContentManagerData,
  ContentStatus,
  SlotCode,
  SlotRowView,
  StreamOptionView,
} from '@/components/content/types';
import {requireAction} from '@/lib/auth/current-user';
import {contentTree} from '@/lib/content/service';
import {prisma} from '@/lib/prisma';
import {chapterCoverage} from '@/lib/questions/service';
import {structureContext} from '@/lib/structure/context';

/**
 * Syllabus content (spec §12.3).
 *
 * `?stream=<id>` picks which stream's tree to show; without it, the first one
 * that has an active syllabus version. The flattening into slot rows happens
 * here rather than in the client component, so the browser receives what it
 * renders and nothing else.
 */
export default async function ContentPage({
  searchParams,
}: {
  searchParams: Promise<{stream?: string}>;
}) {
  await requireAction('content.manage');

  const {stream: wanted} = await searchParams;

  const streams = await prisma.stream.findMany({
    include: {standard: true},
    orderBy: [{standard: {number: 'asc'}}, {code: 'asc'}],
  });

  const options: StreamOptionView[] = streams.map((stream) => ({
    streamId: stream.id,
    streamCode: stream.code,
    streamName: stream.name,
    standardNumber: stream.standard.number,
    standardIsLive: stream.standard.isLive,
  }));

  // The stream asked for, else the first one that actually has a tree. Falling
  // back to "the first stream" would open Std 11 on an empty page for a
  // college whose Std 11 syllabus has not landed yet.
  const candidates = wanted
    ? [wanted, ...streams.map((stream) => stream.id)]
    : streams.map((stream) => stream.id);

  let data: ContentManagerData | null = null;
  for (const streamId of candidates) {
    const tree = await contentTree(streamId);
    if (!tree || tree.chapters.length === 0) continue;
    // Coverage is two numbers per chapter, not one: a chapter can have every
    // slot filled and no question a paper could use (spec §12.3).
    data = toManagerData(tree, await chapterCoverage(streamId));
    break;
  }

  const context = data ? await structureContext(data.streamId) : null;
  return <ContentManagerScreen streams={options} data={data} context={context} />;
}

type Tree = NonNullable<Awaited<ReturnType<typeof contentTree>>>;
type Coverage = Awaited<ReturnType<typeof chapterCoverage>>;

function toManagerData(tree: Tree, coverage: Coverage): ContentManagerData {
  const questionsByChapter = new Map(coverage.map((row) => [row.chapterId, row]));
  const rowsByChapter: Record<string, SlotRowView[]> = {};

  for (const chapter of tree.chapters) {
    const rows: SlotRowView[] = chapter.slots.map((slot) => ({
      key: `${chapter.id}:${slot.slot}`,
      owner: 'chapter' as const,
      ownerId: chapter.id,
      ownerLabel: `${chapter.number} ${chapter.name}`,
      ownerCode: chapter.code,
      slot: slot.slot as SlotCode,
      item: slot.item,
    }));

    for (const topic of chapter.topics) {
      for (const concept of topic.concepts) {
        for (const slot of concept.slots) {
          rows.push({
            key: `${concept.id}:${slot.slot}`,
            owner: 'concept',
            ownerId: concept.id,
            ownerLabel: `${concept.number} ${concept.name}`,
            ownerCode: concept.code,
            slot: slot.slot as SlotCode,
            item: slot.item,
          });
        }
      }
    }

    rowsByChapter[chapter.id] = rows;
  }

  return {
    versionId: tree.versionId,
    versionLabel: tree.versionLabel,
    streamId: tree.streamId,
    streamName: tree.streamName,
    subjectName: tree.subjectName,
    chapters: tree.chapters.map((chapter) => ({
      id: chapter.id,
      code: chapter.code,
      number: chapter.number,
      name: chapter.name,
      filled: chapter.filled,
      published: chapter.published,
      total: chapter.total,
      percent: chapter.total === 0 ? 0 : Math.round((chapter.published / chapter.total) * 100),
      concepts: chapter.topics.reduce((total, topic) => total + topic.concepts.length, 0),
      questionsHave: questionsByChapter.get(chapter.id)?.have ?? 0,
      questionsNeed: questionsByChapter.get(chapter.id)?.need ?? 0,
    })),
    rowsByChapter,
  };
}

/**
 * The client's string unions have to stay in step with the Prisma enums, and
 * nothing at runtime would notice if they drifted. These two lines fail the
 * build instead.
 */
const _slotCodesMatch: Record<ContentSlot, SlotCode> = {
  CHAPTER_MINDMAP: 'CHAPTER_MINDMAP',
  CHAPTER_NOTES: 'CHAPTER_NOTES',
  CHAPTER_PRACTICAL: 'CHAPTER_PRACTICAL',
  CONCEPT_MINDMAP: 'CONCEPT_MINDMAP',
  CONCEPT_EXPLANATION: 'CONCEPT_EXPLANATION',
  CONCEPT_EXTRA: 'CONCEPT_EXTRA',
};
// RESERVED belongs to questions held back for a live exam (D-62); a content
// item never carries it, so it is excluded rather than mapped.
const _statusesMatch: Record<Exclude<PubStatus, 'RESERVED'>, ContentStatus> = {
  DRAFT: 'DRAFT',
  IN_REVIEW: 'IN_REVIEW',
  PUBLISHED: 'PUBLISHED',
  ARCHIVED: 'ARCHIVED',
};
void _slotCodesMatch;
void _statusesMatch;
