/**
 * `pnpm db:pack` (v2 §7): packs the answers of every attempt that finished
 * before packing existed — submitted, fully scored, not a live exam still
 * being checked. Safe to run more than once: a packed attempt is skipped.
 */
import {AttemptStatus, Prisma, PrismaClient} from '@prisma/client';

if (!process.env.DATABASE_URL) process.loadEnvFile();

async function main() {
  const {packAttempt, packLiveExamIfComplete} = await import('../lib/attempts/packed');
  const prisma = new PrismaClient();

  const attempts = await prisma.attempt.findMany({
    where: {
      status: AttemptStatus.SUBMITTED,
      manualPending: false,
      liveExamId: null,
      answers: {equals: Prisma.DbNull},
    },
    select: {id: true},
  });
  let packed = 0;
  for (const attempt of attempts) if (await packAttempt(attempt.id)) packed += 1;

  const exams = await prisma.liveExam.findMany({where: {state: 'ENDED'}, select: {id: true}});
  let live = 0;
  for (const exam of exams) live += await packLiveExamIfComplete(exam.id);

  console.log(`Packed ${packed} papers and ${live} live-exam papers.`);
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
