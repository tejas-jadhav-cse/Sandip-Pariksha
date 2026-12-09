import {SyllabusAdminScreen} from '@/components/syllabus/SyllabusAdminScreen';
import type {
  BlueprintEditorView,
  StreamCardView,
  SyllabusImportView,
  VersionView,
} from '@/components/syllabus/types';
import {requireAction} from '@/lib/auth/current-user';
import {
  listBlueprints,
  listStreamCards,
  listVersions,
  readSyllabusImport,
} from '@/lib/syllabus/service';

/**
 * Syllabus and blueprints (spec §12.4).
 *
 * `?import=<jobId>` opens the review for an upload. The job id is the only
 * thing the browser carries; the file itself is re-read and re-validated on
 * the server, so a stale or forged id shows nothing rather than something
 * wrong (D-31).
 */
export default async function SyllabusAdminPage({
  searchParams,
}: {
  searchParams: Promise<{import?: string}>;
}) {
  await requireAction('syllabus.manage');

  const {import: importId} = await searchParams;
  const [streams, versions, blueprints, job] = await Promise.all([
    listStreamCards(),
    listVersions(),
    listBlueprints(),
    importId ? readSyllabusImport(importId) : Promise.resolve(null),
  ]);

  const streamViews: StreamCardView[] = streams.map((stream) => ({...stream}));

  const versionViews: VersionView[] = versions.map((version) => ({
    id: version.id,
    label: version.label,
    standardNumber: version.standardNumber,
    status: version.status,
    chapters: version.chapters,
    topics: version.topics,
    concepts: version.concepts,
  }));

  const blueprintViews: BlueprintEditorView[] = blueprints.map((row) => ({
    streamId: row.streamId,
    streamCode: row.streamCode,
    streamName: row.streamName,
    versionId: row.versionId,
    versionLabel: row.versionLabel,
    chapters: row.chapters,
    blueprint: row.blueprint,
  }));

  let importView: SyllabusImportView | null = null;
  if (job) {
    const {preview} = job;
    importView = {
      id: job.id,
      fileName: job.fileName,
      totalRows: preview.totalRows,
      standard: preview.standard,
      chapters: preview.counts.chapters,
      topics: preview.counts.topics,
      concepts: preview.counts.concepts,
      streamCodes: preview.streams.map((stream) => stream.streamCode),
      reviewChapters: preview.streams.flatMap((stream) =>
        stream.chapters.map((chapter) => ({
          streamCode: stream.streamCode,
          code: chapter.code,
          number: chapter.number,
          name: chapter.name,
          topics: chapter.topics.length,
          concepts: chapter.topics.reduce((total, topic) => total + topic.concepts.length, 0),
        })),
      ),
      // One row per problem, so the table reads as a to-do list rather than a
      // paragraph per line (the students import does the same).
      errors: preview.errors.flatMap((error) =>
        error.problems.map((problem) => ({
          rowNumber: error.rowNumber,
          conceptNo: error.conceptNo,
          conceptName: error.conceptName,
          problem,
        })),
      ),
      missingColumns: preview.missingColumns,
      takenLabels: job.takenLabels,
      suggestedLabel: suggestLabel(job.takenLabels),
    };
  }

  return (
    <SyllabusAdminScreen
      streams={streamViews}
      versions={versionViews}
      blueprints={blueprintViews}
      importJob={importView}
    />
  );
}

/**
 * The academic year after the newest one already loaded.
 *
 * A guess the super admin can overwrite, not a rule: it saves typing in the
 * ordinary case (last year was 2026-27, this file is 2027-28) and gets out of
 * the way otherwise.
 */
function suggestLabel(taken: readonly string[]): string {
  const years = taken
    .map((label) => /^(\d{4})-(\d{2})$/.exec(label))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => Number(match[1]));

  const newest = years.length > 0 ? Math.max(...years) : new Date().getFullYear();
  const next = newest + 1;
  return `${next}-${String((next + 1) % 100).padStart(2, '0')}`;
}
