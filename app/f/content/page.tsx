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
    data = toManagerData(tree);
    break;
  }

  return <ContentManagerScreen streams={options} data={data} />;
}

type Tree = NonNullable<Awaited<ReturnType<typeof contentTree>>>;

function toManagerData(tree: Tree): ContentManagerData {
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
const _statusesMatch: Record<PubStatus, ContentStatus> = {
  DRAFT: 'DRAFT',
  IN_REVIEW: 'IN_REVIEW',
  PUBLISHED: 'PUBLISHED',
  ARCHIVED: 'ARCHIVED',
};
void _slotCodesMatch;
void _statusesMatch;
