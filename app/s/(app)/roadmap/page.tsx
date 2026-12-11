import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {RoadmapScreen} from '@/components/roadmaps/RoadmapScreen';
import type {MapNodeView, NodeStatusCode, RoadmapScreenView} from '@/components/roadmaps/types';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {requireUser} from '@/lib/auth/current-user';
import {studentRoadmap} from '@/lib/roadmaps/student';

/**
 * The Syllabus Roadmap (M10A §7.1) — the student's study side.
 *
 * It replaces the chapter-and-concept browser M4 built. The syllabus is one
 * poster now, and this is that poster's tree drawn natively, so a topic can
 * be ticked off, linked to and read by a screen reader.
 *
 * A Std 11 student still sees "Coming soon": the standard is seeded but not
 * launched (spec §1, §2.5), and the check is on the standard rather than on
 * whether a poster happens to exist.
 */
export default async function StudentRoadmapPage() {
  const user = await requireUser('/s/roadmap');
  const student = user.student;
  const t = await getTranslations('roadmap');

  if (!student || !student.standardIsLive) {
    return <ComingSoon standardNumber={student?.standardNumber ?? 11} />;
  }

  const roadmap = await studentRoadmap(user);
  if (!roadmap) {
    return (
      <Card padding={6}>
        <Stack gap={3}>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('notPublished')}</Text>
          <Stack gap={2}>
            <Button as={Link} href="/s/practice" variant="primary" label={t('goPractice')} />
          </Stack>
        </Stack>
      </Card>
    );
  }

  const placed = new Map(roadmap.layout.nodes.map((node) => [node.key, node]));

  const nodes: MapNodeView[] = roadmap.nodes.map((node) => {
    const box = placed.get(node.key);
    return {
      key: node.key,
      parentKey: node.parentKey,
      level: node.level,
      label: node.label,
      sectionCode: node.sectionCode,
      summary: node.summary,
      body: node.body,
      chapterNumber: node.chapterNumber,
      totals: node.totals,
      x: box?.x ?? 0,
      y: box?.y ?? 0,
      w: box?.w ?? 100,
      h: box?.h ?? 28,
      depth: box?.depth ?? 0,
      lines: box?.lines ?? [node.label],
    };
  });

  const view: RoadmapScreenView = {
    streamName: roadmap.streamName,
    documentId: roadmap.documentId,
    revision: roadmap.revision,
    title: roadmap.title,
    posterWidth: roadmap.width,
    posterHeight: roadmap.height,
    creditsText: roadmap.creditsText,
    overall: roadmap.overall,
    nodes,
    edges: roadmap.layout.edges,
    mapWidth: roadmap.layout.width,
    mapHeight: roadmap.layout.height,
    spineX: roadmap.layout.spineX,
    chapters: roadmap.chapters,
    statuses: roadmap.statuses as Record<string, NodeStatusCode>,
    teacherFiles: roadmap.teacherFiles,
  };

  return <RoadmapScreen view={view} />;
}
