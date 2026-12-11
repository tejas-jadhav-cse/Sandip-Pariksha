import {notFound} from 'next/navigation';
import {requireAction} from '@/lib/auth/current-user';
import {prisma} from '@/lib/prisma';
import {ReviewScreen} from '@/components/roadmaps/ReviewScreen';
import type {ReviewNodeView, ReviewScreenView} from '@/components/roadmaps/types';
import {publishRoadmapAction, unpublishRoadmapAction} from '../../actions';

/** Checking a poster before students see it (M10A §7.4). */

export const dynamic = 'force-dynamic';

export default async function RoadmapReviewPage({params}: {params: Promise<{docId: string}>}) {
  await requireAction('content.manage');
  const {docId} = await params;

  const document = await prisma.roadmapDocument.findUnique({
    where: {id: docId},
    select: {
      id: true,
      title: true,
      kind: true,
      status: true,
      revision: true,
      width: true,
      height: true,
      imageWidth: true,
      imageHeight: true,
      creditsBox: true,
      creditsText: true,
      declaredCounts: true,
      foundCounts: true,
      extractionLog: true,
      nodes: {
        orderBy: {order: 'asc'},
        select: {
          id: true,
          key: true,
          parentId: true,
          level: true,
          label: true,
          sectionCode: true,
          summary: true,
          box: true,
          confidence: true,
          _count: {select: {children: true}},
        },
      },
      callouts: {select: {id: true, kind: true, text: true}},
      regions: {select: {id: true, kind: true, label: true}},
    },
  });
  if (!document) notFound();

  const log = (document.extractionLog ?? {}) as {warnings?: unknown; countsAgree?: unknown};
  const warnings = Array.isArray(log.warnings) ? (log.warnings as string[]) : [];

  const counts = (value: unknown): string | null => {
    const parsed = value as {branches?: number; topics?: number; subNodes?: number} | null;
    if (!parsed) return null;
    return [parsed.branches, parsed.topics, parsed.subNodes]
      .filter((entry) => entry !== undefined)
      .join(' · ');
  };

  // Depth from the key's own shape — it is a path, so its segments are the
  // nesting. No second walk of the tree needed.
  const prefixLength = document.nodes.reduce(
    (shortest, node) => Math.min(shortest, node.key.split('/').length),
    Infinity,
  );

  const nodes: ReviewNodeView[] = document.nodes.map((node) => ({
    id: node.id,
    key: node.key,
    parentId: node.parentId,
    level: node.level,
    label: node.label,
    sectionCode: node.sectionCode,
    summary: node.summary,
    box: node.box as ReviewNodeView['box'],
    confidence: node.confidence,
    depth: Math.max(0, node.key.split('/').length - prefixLength),
    children: node._count.children,
  }));

  const view: ReviewScreenView = {
    documentId: document.id,
    title: document.title,
    kind: document.kind,
    status: document.status,
    revision: document.revision,
    width: document.width || 1,
    height: document.height || 1,
    imageWidth: document.imageWidth,
    imageHeight: document.imageHeight,
    creditsBox: document.creditsBox as ReviewScreenView['creditsBox'],
    creditsText: document.creditsText,
    declared: counts(document.declaredCounts),
    found: counts(document.foundCounts),
    countsAgree: log.countsAgree !== false,
    warnings,
    nodes,
    callouts: document.callouts,
    regions: document.regions,
    lowConfidence: nodes.filter((node) => node.confidence < 1).map((node) => node.label),
  };

  return (
    <ReviewScreen view={view} publish={publishRoadmapAction} unpublish={unpublishRoadmapAction} />
  );
}
