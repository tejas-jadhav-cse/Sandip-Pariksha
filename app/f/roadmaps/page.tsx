import {requireAction} from '@/lib/auth/current-user';
import {prisma} from '@/lib/prisma';
import {roadmapSlots} from '@/lib/roadmaps/service';
import {RoadmapsScreen} from '@/components/roadmaps/RoadmapsScreen';
import type {RoadmapsScreenView, SlotView} from '@/components/roadmaps/types';

/**
 * The seven slots of a stream (M10A §7.4).
 *
 * This replaces M4's study-content upload screen for roadmaps; the content
 * slots themselves are untouched and still carry the official syllabus PDF.
 */

export const dynamic = 'force-dynamic';

export default async function FacultyRoadmapsPage({
  searchParams,
}: {
  searchParams: Promise<{stream?: string}>;
}) {
  await requireAction('content.manage');
  const {stream} = await searchParams;

  const streams = await prisma.stream.findMany({
    where: {standard: {isLive: true}},
    orderBy: {code: 'asc'},
    select: {id: true, code: true, name: true},
  });

  const streamId = stream && streams.some((entry) => entry.id === stream) ? stream : streams[0]?.id;
  const slots = streamId ? await roadmapSlots(streamId) : [];

  const view: RoadmapsScreenView = {
    streams,
    streamId: streamId ?? '',
    slots: slots.map((slot): SlotView => {
      const document = slot.document;
      const found = document?.foundCounts;
      const declared = document?.declaredCounts;

      const structure = found
        ? [found.branches, found.topics, found.subNodes].filter((n) => n !== undefined).join(' · ')
        : null;

      // The row's one-line verdict: what the poster claims against what we
      // found, which is the thing a teacher is really checking.
      let check: SlotView['check'] = {tone: 'none', text: '—'};
      if (document && declared && found) {
        const agrees =
          declared.branches === found.branches &&
          declared.topics === found.topics &&
          declared.subNodes === found.subNodes;
        check = agrees
          ? {tone: 'ok', text: 'Matches the poster'}
          : {
              tone: 'warn',
              text: `Header says ${declared.topics} topics, found ${found.topics}`,
            };
      } else if (document && document.warnings.length > 0) {
        check = {tone: 'warn', text: `${document.warnings.length} to confirm`};
      } else if (document && document.nodes > 0) {
        check = {tone: 'ok', text: `${document.nodes} nodes`};
      }

      return {
        key: `${slot.kind}-${slot.chapterId ?? 'all'}`,
        kind: slot.kind,
        chapterId: slot.chapterId,
        chapterNumber: slot.chapterNumber,
        title: slot.title,
        status: document ? document.status : 'EMPTY',
        documentId: document?.id ?? null,
        revision: document?.revision ?? null,
        structure,
        check,
        nodes: document?.nodes ?? 0,
        warnings: document?.warnings ?? [],
      };
    }),
  };

  return <RoadmapsScreen view={view} />;
}
