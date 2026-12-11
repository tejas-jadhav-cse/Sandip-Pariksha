/**
 * Database seed (spec §17 M1).
 *
 * Idempotent: every write is an upsert or a create-if-absent, so `pnpm db:seed`
 * can be re-run against an existing database without clobbering anything a
 * person changed. `pnpm db:reset` drops and replays migrations first.
 *
 * Two tiers:
 *   always      standards, streams, the 2026-27 syllabus version, chapters,
 *               topics, concepts, both blueprints, settings, the super admin.
 *   SEED_SAMPLE demo faculty, demo students, batches and the sample question
 *               bank. Development only — production never sets it.
 */
import {Prisma, PrismaClient, PubStatus, Role, VersionStatus} from '@prisma/client';
import {hashPassword} from '../lib/auth/password';
import {loadDotEnv} from '../lib/load-dotenv';
import {type Blueprint, validateBlueprint} from '../lib/engine/blueprint';
import {BLUEPRINTS} from './seed/blueprints';
import {DEMO_BATCHES, DEMO_FACULTY, DEMO_STUDENTS} from './seed/demo-users';
import {buildSampleQuestionsForChapter, type SampleConceptRef} from './seed/sample-questions';
import {DEFAULT_SETTINGS} from './seed/settings';
import {
  ELEVENTH_SYLLABUS,
  TWELFTH_SYLLABUS,
  chapterCode,
  conceptCode,
  type SeedStreamSyllabus,
} from './seed/syllabus';

loadDotEnv();

const prisma = new PrismaClient();

const ACADEMIC_YEAR = '2026-27';
const SYLLABUS_VERSION = '2026-27';
/** Every blueprint cell fillable three times over (spec §17 M1). */
const SAMPLE_REPEATS = 3;

const seedSample = process.env.SEED_SAMPLE === 'true';

function log(message: string): void {
  process.stdout.write(`${message}\n`);
}

// ---------------------------------------------------------------------------

/**
 * School → Class → Course → Subject (M10A §2.1).
 *
 * The tables still say Standard and Stream; the UI says Class and Course
 * (D-89). Every course gets one Information Technology subject, which is what
 * chapters, blueprints and roadmaps hang off.
 */
async function seedStructure() {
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

async function seedVersion(standardId: string, status: VersionStatus) {
  return prisma.syllabusVersion.upsert({
    where: {standardId_label: {standardId, label: SYLLABUS_VERSION}},
    update: {status},
    create: {standardId, label: SYLLABUS_VERSION, status},
  });
}

/** Writes one stream's chapter → topic → concept tree. Returns concepts by chapter code. */
async function seedTree(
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

async function seedBlueprint(subjectId: string, versionId: string, blueprint: Blueprint) {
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

async function seedSuperAdmin() {
  const email = process.env.SUPER_ADMIN_EMAIL;
  const password = process.env.SUPER_ADMIN_INITIAL_PASSWORD;
  if (!email || !password) {
    throw new Error('SUPER_ADMIN_EMAIL and SUPER_ADMIN_INITIAL_PASSWORD are required to seed.');
  }

  const existing = await prisma.user.findUnique({where: {loginId: email}});
  if (existing) return {created: false, email};

  await prisma.user.create({
    data: {
      role: Role.SUPER_ADMIN,
      loginId: email,
      passwordHash: await hashPassword(password),
      // TOTP is enrolled on first sign-in, which shows the QR code (M2).
      totpSecret: null,
      mustChangePassword: false,
    },
  });
  return {created: true, email};
}

async function seedDemoPeople(
  streams: Map<string, {id: string}>,
  academicYearId: string,
): Promise<{faculty: string; students: number}> {
  const facultyUser = await prisma.user.upsert({
    where: {loginId: DEMO_FACULTY.facultyId},
    update: {},
    create: {
      role: Role.FACULTY,
      loginId: DEMO_FACULTY.facultyId,
      passwordHash: await hashPassword(DEMO_FACULTY.password),
      faculty: {
        create: {
          facultyId: DEMO_FACULTY.facultyId,
          name: DEMO_FACULTY.name,
          email: DEMO_FACULTY.email,
          batchScope: [],
        },
      },
    },
  });

  for (const student of DEMO_STUDENTS) {
    const stream = streams.get(student.streamCode);
    if (!stream) throw new Error(`Unknown stream ${student.streamCode} for ${student.prn}`);

    await prisma.user.upsert({
      where: {loginId: student.prn},
      update: {},
      create: {
        role: Role.STUDENT,
        loginId: student.prn,
        passwordHash: await hashPassword(student.password),
        student: {
          create: {
            prn: student.prn,
            fullName: student.fullName,
            streamId: stream.id,
            division: student.division,
            rollNo: student.rollNo,
            academicYearId,
            gender: student.gender,
            mobile: student.mobile,
            parentName: student.parentName,
            parentMobile: student.parentMobile,
          },
        },
      },
    });
  }

  for (const batch of DEMO_BATCHES) {
    const stream = streams.get(batch.streamCode);
    if (!stream) continue;

    const row = await prisma.batch.upsert({
      where: {academicYearId_name: {academicYearId, name: batch.name}},
      update: {streamId: stream.id},
      create: {name: batch.name, academicYearId, streamId: stream.id},
    });

    const members = DEMO_STUDENTS.filter(
      (s) => s.streamCode === batch.streamCode && batch.divisions.includes(s.division),
    );
    for (const member of members) {
      // BatchStudent points at StudentProfile, whose id is the user id.
      const profile = await prisma.studentProfile.findUnique({where: {prn: member.prn}});
      if (!profile) continue;
      await prisma.batchStudent.upsert({
        where: {batchId_studentId: {batchId: row.id, studentId: profile.userId}},
        update: {},
        create: {batchId: row.id, studentId: profile.userId},
      });
    }
  }

  return {faculty: facultyUser.loginId, students: DEMO_STUDENTS.length};
}

async function seedSampleQuestions(
  conceptsByChapter: Map<string, SampleConceptRef[]>,
  blueprint: Blueprint,
  createdById: string,
): Promise<number> {
  let written = 0;

  for (const [code, concepts] of conceptsByChapter) {
    if (concepts.length === 0) continue;

    const conceptIds = concepts.map((c) => c.id);
    // Re-running the seed must not pile up duplicates.
    await prisma.question.deleteMany({where: {source: 'SAMPLE', conceptId: {in: conceptIds}}});

    const rows = buildSampleQuestionsForChapter({
      blueprint,
      chapterCode: code,
      concepts,
      createdById,
      repeats: SAMPLE_REPEATS,
    });
    if (rows.length === 0) continue;

    const result = await prisma.question.createMany({data: rows});
    written += result.count;
  }

  return written;
}

async function seedSettings(): Promise<number> {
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

// ---------------------------------------------------------------------------

async function main() {
  log('Seeding HSC IT Practice LMS\n');

  const year = await prisma.academicYear.upsert({
    where: {label: ACADEMIC_YEAR},
    update: {},
    create: {label: ACADEMIC_YEAR},
  });
  log(`  academic year      ${year.label}`);

  const {school, eleventh, twelfth, streams, subjects} = await seedStructure();
  log(`  school             ${school.name}`);
  log(`  classes            11th (not live), 12th (live)`);
  log(`  courses            ${[...streams.keys()].join(', ')}`);
  log(`  subjects           Information Technology in each course`);

  const twelfthVersion = await seedVersion(twelfth.id, VersionStatus.ACTIVE);
  const eleventhVersion = await seedVersion(eleventh.id, VersionStatus.DRAFT);
  log(`  syllabus versions  12 → ${SYLLABUS_VERSION} ACTIVE, 11 → ${SYLLABUS_VERSION} DRAFT`);

  const conceptsByChapter = new Map<string, Map<string, SampleConceptRef[]>>();
  for (const syllabus of TWELFTH_SYLLABUS) {
    const stream = streams.get(syllabus.streamCode)!;
    const subject = subjects.get(syllabus.streamCode)!;
    const tree = await seedTree(twelfthVersion.id, stream.id, subject.id, syllabus);
    conceptsByChapter.set(syllabus.streamCode, tree);
    const concepts = [...tree.values()].flat().length;
    log(
      `  ${syllabus.streamCode.padEnd(10)}         ${tree.size} chapters, ${concepts} sample concepts`,
    );
  }

  const eleventhStream = streams.get(ELEVENTH_SYLLABUS.streamCode)!;
  const eleventhSubject = subjects.get(ELEVENTH_SYLLABUS.streamCode)!;
  await seedTree(eleventhVersion.id, eleventhStream.id, eleventhSubject.id, ELEVENTH_SYLLABUS);
  log(
    `  XI_COMMON          ${ELEVENTH_SYLLABUS.chapters.length} placeholder chapters, no concepts yet`,
  );

  for (const [code, blueprint] of Object.entries(BLUEPRINTS)) {
    const subject = subjects.get(code)!;
    const report = await seedBlueprint(subject.id, twelfthVersion.id, blueprint);
    log(`  blueprint ${code.padEnd(8)} total ${report.grandTotal} marks · valid`);
  }

  const settings = await seedSettings();
  log(
    `  settings           ${settings} created, ${DEFAULT_SETTINGS.length - settings} already present`,
  );

  const admin = await seedSuperAdmin();
  log(`  super admin        ${admin.email} ${admin.created ? '(created)' : '(already present)'}`);

  if (!seedSample) {
    log('\nSEED_SAMPLE is not true — skipping demo accounts and sample questions.');
    return;
  }

  const people = await seedDemoPeople(streams, year.id);
  log(`  demo faculty       ${people.faculty}`);
  log(`  demo students      ${people.students} across ${DEMO_BATCHES.length} batches`);

  const faculty = await prisma.user.findUniqueOrThrow({where: {loginId: DEMO_FACULTY.facultyId}});
  let questions = 0;
  for (const [code, blueprint] of Object.entries(BLUEPRINTS)) {
    const tree = conceptsByChapter.get(code);
    if (!tree) continue;
    questions += await seedSampleQuestions(tree, blueprint, faculty.id);
  }
  log(`  sample questions   ${questions} PUBLISHED (source=SAMPLE, every cell ×${SAMPLE_REPEATS})`);

  const published = await prisma.question.count({where: {status: PubStatus.PUBLISHED}});
  log(`\nDone. ${published} published questions in the bank.`);
  log('Demo sign-ins are listed in README.md §Demo accounts.');
}

main()
  .catch((error: unknown) => {
    process.exitCode = 1;
    console.error(error instanceof Error ? error.message : error);
  })
  .finally(() => prisma.$disconnect());
