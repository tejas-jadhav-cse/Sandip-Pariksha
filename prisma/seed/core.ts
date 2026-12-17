/**
 * The part of the seed that production needs too (Phase 2 §G1.4): the
 * structure, the syllabus versions, chapters, blueprints and settings
 * defaults. `prisma/seed.ts` (development) and `prisma/seed-prod.ts` both
 * call these; neither copies them.
 *
 * Every write is an upsert or create-if-absent, so re-running is safe and
 * never undoes a change a person made in the app.
 */
import {Prisma, type PrismaClient, VersionStatus} from '@prisma/client';
import {type Blueprint, validateBlueprint} from '../../lib/engine/blueprint';
import {BLUEPRINTS} from './blueprints';
import {DEFAULT_SETTINGS} from './settings';
import {
  ELEVENTH_SYLLABUS,
  TWELFTH_SYLLABUS,
  chapterCode,
  conceptCode,
  type SeedStreamSyllabus,
} from './syllabus';
import type {SampleConceptRef} from './sample-questions';

export const ACADEMIC_YEAR = '2026-27';
export const SYLLABUS_VERSION = '2026-27';

export async function seedAcademicYear(prisma: PrismaClient) {
  return prisma.academicYear.upsert({
    where: {label: ACADEMIC_YEAR},
    update: {},
    create: {label: ACADEMIC_YEAR},
  });
}

/**
 * School → Class → Course → Subject (M10A §2.1).
 *
 * The tables still say Standard and Stream; the UI says Class and Course
 * (D-89). Every course gets one Information Technology subject, which is what
 * chapters, blueprints and roadmaps hang off.
 */
export async function seedStructure(prisma: PrismaClient) {
  const school = await prisma.school.upsert({
    where: {code: 'SUJC'},
    update: {name: 'Sandip University Junior College', shortName: 'SUJC', order: 0},
    create: {
      code: 'SUJC',
      name: 'Sandip University Junior College',
      shortName: 'SUJC',
      order: 0,
    },
  });

  const eleventh = await prisma.standard.upsert({
    where: {number: 11},
    update: {isLive: false, name: '11th', schoolId: school.id, order: 11},
    create: {number: 11, isLive: false, name: '11th', schoolId: school.id, order: 11},
  });
  const twelfth = await prisma.standard.upsert({
    where: {number: 12},
    update: {isLive: true, name: '12th', schoolId: school.id, order: 12},
    create: {number: 12, isLive: true, name: '12th', schoolId: school.id, order: 12},
  });

  const streamSpecs = [
    {code: 'SCI', name: 'Science', boardSubjectCode: '97', standardId: twelfth.id, order: 0},
    {code: 'COM', name: 'Commerce', boardSubjectCode: '99', standardId: twelfth.id, order: 1},
    // The 11th syllabus is common to both streams, so its course is
    // "General" and stays coming-soon until the NEP syllabus lands (§2.1).
    {
      code: 'XI_COMMON',
      name: 'General',
      boardSubjectCode: null,
      standardId: eleventh.id,
      order: 0,
    },
  ];

  const streams = new Map<string, {id: string}>();
  const subjects = new Map<string, {id: string}>();
  for (const spec of streamSpecs) {
    const stream = await prisma.stream.upsert({
      where: {code: spec.code},
      update: {
        name: spec.name,
        boardSubjectCode: spec.boardSubjectCode,
        standardId: spec.standardId,
        order: spec.order,
      },
      create: spec,
    });
    streams.set(spec.code, stream);

    const subject = await prisma.subject.upsert({
      where: {courseId_name: {courseId: stream.id, name: 'Information Technology'}},
      update: {code: 'IT', order: 0, archived: false},
      create: {courseId: stream.id, name: 'Information Technology', code: 'IT', order: 0},
    });
    subjects.set(spec.code, subject);
  }

  return {school, eleventh, twelfth, streams, subjects};
}

export async function seedVersion(prisma: PrismaClient, standardId: string, status: VersionStatus) {
  return prisma.syllabusVersion.upsert({
    where: {standardId_label: {standardId, label: SYLLABUS_VERSION}},
    update: {status},
    create: {standardId, label: SYLLABUS_VERSION, status},
  });
}

/** Writes one stream's chapter → topic → concept tree. Returns concepts by chapter code. */
export async function seedTree(
  prisma: PrismaClient,
  versionId: string,
  streamId: string,
  subjectId: string,
  syllabus: SeedStreamSyllabus,
): Promise<Map<string, SampleConceptRef[]>> {
  const byChapter = new Map<string, SampleConceptRef[]>();

  for (const chapter of syllabus.chapters) {
    const code = chapterCode(syllabus.streamCode, chapter.number);
    const row = await prisma.chapter.upsert({
      where: {versionId_code: {versionId, code}},
      update: {name: chapter.name, number: chapter.number, streamId, subjectId},
      create: {versionId, streamId, subjectId, number: chapter.number, code, name: chapter.name},
    });

    const concepts: SampleConceptRef[] = [];

    for (const topic of chapter.topics) {
      const topicRow = await prisma.topic.upsert({
        where: {chapterId_number: {chapterId: row.id, number: topic.number}},
        update: {name: topic.name, versionId},
        create: {versionId, chapterId: row.id, number: topic.number, name: topic.name},
      });

      for (const concept of topic.concepts) {
        const cCode = conceptCode(syllabus.streamCode, concept.number);
        const conceptRow = await prisma.concept.upsert({
          where: {versionId_code: {versionId, code: cCode}},
          update: {
            name: concept.name,
            summary: concept.summary,
            number: concept.number,
            topicId: topicRow.id,
          },
          create: {
            versionId,
            topicId: topicRow.id,
            number: concept.number,
            code: cCode,
            name: concept.name,
            summary: concept.summary,
          },
        });
        concepts.push({id: conceptRow.id, name: conceptRow.name, code: conceptRow.code});
      }
    }

    byChapter.set(code, concepts);
  }

  return byChapter;
}

export async function seedBlueprint(
  prisma: PrismaClient,
  subjectId: string,
  versionId: string,
  blueprint: Blueprint,
) {
  const report = validateBlueprint(blueprint);
  if (!report.ok) {
    const detail = report.issues.map((i) => `  - ${i.message}`).join('\n');
    throw new Error(`Blueprint for subject ${subjectId} is invalid:\n${detail}`);
  }

  await prisma.blueprint.upsert({
    where: {subjectId_versionId: {subjectId, versionId}},
    update: {data: blueprint as unknown as object},
    create: {subjectId, versionId, data: blueprint as unknown as object},
  });

  return report;
}

export async function seedSettings(prisma: PrismaClient): Promise<number> {
  let created = 0;
  for (const setting of DEFAULT_SETTINGS) {
    const existing = await prisma.setting.findUnique({where: {key: setting.key}});
    if (existing) continue;
    await prisma.setting.create({
      data: {key: setting.key, value: setting.value === null ? Prisma.JsonNull : setting.value},
    });
    created += 1;
  }
  return created;
}

/** Chapters only: the topics and concepts come from each chapter's roadmap (D-123). */
function chaptersOnly(syllabus: SeedStreamSyllabus): SeedStreamSyllabus {
  return {...syllabus, chapters: syllabus.chapters.map((chapter) => ({...chapter, topics: []}))};
}

/**
 * School → classes → courses → subjects → chapters, the syllabus versions,
 * both blueprints and the settings defaults.
 *
 * `sampleConcepts` is the development seed's choice: the SAMPLE topics and
 * concepts the sample questions hang off. Production passes false and gets
 * the chapters alone.
 */
export async function seedFoundation(
  prisma: PrismaClient,
  {sampleConcepts, log}: {sampleConcepts: boolean; log: (line: string) => void},
) {
  const year = await seedAcademicYear(prisma);
  log(`  academic year      ${year.label}`);

  const {school, eleventh, twelfth, streams, subjects} = await seedStructure(prisma);
  log(`  school             ${school.name}`);
  log(`  classes            11th (not live), 12th (live)`);
  log(`  courses            ${[...streams.keys()].join(', ')}`);
  log(`  subjects           Information Technology in each course`);

  const twelfthVersion = await seedVersion(prisma, twelfth.id, VersionStatus.ACTIVE);
  const eleventhVersion = await seedVersion(prisma, eleventh.id, VersionStatus.DRAFT);
  log(`  syllabus versions  12 → ${SYLLABUS_VERSION} ACTIVE, 11 → ${SYLLABUS_VERSION} DRAFT`);

  const conceptsByChapter = new Map<string, Map<string, SampleConceptRef[]>>();
  for (const full of TWELFTH_SYLLABUS) {
    const syllabus = sampleConcepts ? full : chaptersOnly(full);
    const stream = streams.get(syllabus.streamCode)!;
    const subject = subjects.get(syllabus.streamCode)!;
    const tree = await seedTree(prisma, twelfthVersion.id, stream.id, subject.id, syllabus);
    conceptsByChapter.set(syllabus.streamCode, tree);
    const concepts = [...tree.values()].flat().length;
    log(
      `  ${syllabus.streamCode.padEnd(10)}         ${tree.size} chapters${sampleConcepts ? `, ${concepts} sample concepts` : ''}`,
    );
  }

  const eleventhStream = streams.get(ELEVENTH_SYLLABUS.streamCode)!;
  const eleventhSubject = subjects.get(ELEVENTH_SYLLABUS.streamCode)!;
  await seedTree(
    prisma,
    eleventhVersion.id,
    eleventhStream.id,
    eleventhSubject.id,
    chaptersOnly(ELEVENTH_SYLLABUS),
  );
  log(
    `  XI_COMMON          ${ELEVENTH_SYLLABUS.chapters.length} placeholder chapters, no concepts yet`,
  );

  for (const [code, blueprint] of Object.entries(BLUEPRINTS)) {
    const subject = subjects.get(code)!;
    const report = await seedBlueprint(prisma, subject.id, twelfthVersion.id, blueprint);
    log(`  blueprint ${code.padEnd(8)} total ${report.grandTotal} marks · valid`);
  }

  const settings = await seedSettings(prisma);
  log(
    `  settings           ${settings} created, ${DEFAULT_SETTINGS.length - settings} already present`,
  );

  return {year, streams, conceptsByChapter};
}
