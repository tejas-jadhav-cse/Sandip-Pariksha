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
import {PrismaClient, PubStatus, Role} from '@prisma/client';
import {hashPassword} from '../lib/auth/password';
import {loadDotEnv} from '../lib/load-dotenv';
import type {Blueprint} from '../lib/engine/blueprint';
import {BLUEPRINTS} from './seed/blueprints';
import {seedFoundation} from './seed/core';
import {DEMO_BATCHES, DEMO_FACULTY, DEMO_STUDENTS} from './seed/demo-users';
import {buildSampleQuestionsForChapter, type SampleConceptRef} from './seed/sample-questions';

loadDotEnv();

const prisma = new PrismaClient();

/** Every blueprint cell fillable three times over (spec §17 M1). */
const SAMPLE_REPEATS = 3;

const seedSample = process.env.SEED_SAMPLE === 'true';

function log(message: string): void {
  process.stdout.write(`${message}\n`);
}

// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------

async function main() {
  // The development seed makes a super admin from SUPER_ADMIN_INITIAL_PASSWORD
  // with no authenticator, which is a free account for whoever signs in first.
  // Production uses `pnpm seed:prod` and `pnpm admin:create` (Phase 2 §G1.4).
  if (process.env.NODE_ENV === 'production') {
    throw new Error('This is the development seed. On a server run: pnpm seed:prod');
  }

  log('Seeding HSC IT Practice LMS\n');

  const {year, streams, conceptsByChapter} = await seedFoundation(prisma, {
    sampleConcepts: true,
    log,
  });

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
