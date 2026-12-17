/**
 * `pnpm seed:prod` — the production seed (Phase 2 §G1.4).
 *
 * Creates ONLY what a fresh college server needs before anyone signs in:
 *   - the school → classes → courses → subjects → chapters structure
 *     (12th Science and Commerce live, 11th "coming soon"),
 *   - the 2026-27 academic year and syllabus versions,
 *   - the XII Science and XII Commerce blueprints,
 *   - the settings defaults.
 *
 * It creates no students, no faculty, no questions, no roadmaps and no super
 * admin. The super admin comes from `pnpm admin:create --email …`, which
 * stores nothing in any file; faculty are added from /sa/faculty; topics and
 * concepts arrive with each chapter's roadmap (D-123).
 *
 * Safe to run twice: every write is an upsert or create-if-absent.
 */
import {PrismaClient} from '@prisma/client';
import {loadDotEnv} from '../lib/load-dotenv';
import {seedFoundation} from './seed/core';

loadDotEnv();

const prisma = new PrismaClient();

function log(message: string): void {
  process.stdout.write(`${message}\n`);
}

async function main() {
  log('Production seed: structure, blueprints and settings only\n');
  await seedFoundation(prisma, {sampleConcepts: false, log});

  const [students, faculty, questions, admins] = await Promise.all([
    prisma.user.count({where: {role: 'STUDENT'}}),
    prisma.user.count({where: {role: 'FACULTY'}}),
    prisma.question.count(),
    prisma.user.count({where: {role: 'SUPER_ADMIN', deletedAt: null}}),
  ]);
  log(`\nDone. ${students} students, ${faculty} faculty, ${questions} questions in the database.`);
  if (admins === 0) {
    log('No super admin yet. Next: pnpm admin:create --email <address>');
  }
}

main()
  .catch((error: unknown) => {
    process.exitCode = 1;
    console.error(error instanceof Error ? error.message : error);
  })
  .finally(() => prisma.$disconnect());
