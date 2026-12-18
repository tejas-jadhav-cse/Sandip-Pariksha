/**
 * The load test's accounts and exam — Phase 2 §G5.1, DECISIONS.md D-136.
 *
 * Runs where the database is: on the server, inside the worker image.
 *
 *   scripts/dc.sh run --rm worker node scripts/load/fixture.mjs setup --students 350
 *   scripts/dc.sh run --rm worker node scripts/load/fixture.mjs status
 *   scripts/dc.sh run --rm worker node scripts/load/fixture.mjs cleanup
 *
 * `setup` makes, in a batch of its own ("Load test batch"):
 *   - students LOADVU0000…, all with one password,
 *   - a teacher LOADFAC-01 who runs the exam,
 *   - a paper of published objective questions from the course,
 *   - a live exam with the code qqq-test-run, its lobby open.
 * It prints both passwords once. Running it again replaces everything.
 *
 * `cleanup` removes every row the test made or caused: the accounts, their
 * sessions, attempts, answers, practice sessions, statistics, notifications
 * and audit rows, the paper, the exam and the batch. Nothing else is touched;
 * every query is keyed on the LOADVU / LOADFAC-01 logins or the qqq-test-run code.
 */

import {randomBytes} from 'node:crypto';
import process from 'node:process';
import {PrismaClient} from '@prisma/client';
import {hash} from '@node-rs/argon2';
import {BATCH_NAME, EXAM_CODE, FACULTY_LOGIN, PRN_PREFIX, args, prnFor, say} from './common.mjs';

const prisma = new PrismaClient();
const OBJECTIVE = ['FIB', 'TF', 'MCQ1', 'MCQ2', 'MCQ3'];

/** No look-alikes (O/0, I/l/1), like the passwords on login slips. */
function password() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(12);
  return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join('');
}

const argon = (plain) =>
  hash(plain, {algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1});

async function loadUsers() {
  return prisma.user.findMany({
    where: {OR: [{loginId: {startsWith: PRN_PREFIX}}, {loginId: FACULTY_LOGIN}]},
    select: {id: true},
  });
}

export async function cleanup() {
  const exams = await prisma.liveExam.findMany({
    where: {code: EXAM_CODE},
    select: {id: true, paperId: true},
  });
  for (const exam of exams) {
    await prisma.integrityEvent.deleteMany({where: {attempt: {liveExamId: exam.id}}});
    await prisma.response.deleteMany({where: {attempt: {liveExamId: exam.id}}});
    await prisma.attempt.deleteMany({where: {liveExamId: exam.id}});
    await prisma.liveParticipant.deleteMany({where: {liveExamId: exam.id}});
    await prisma.liveExam.delete({where: {id: exam.id}});
    await prisma.paperItem.deleteMany({where: {paperId: exam.paperId}});
    await prisma.paper.delete({where: {id: exam.paperId}}).catch(() => undefined);
  }

  const ids = (await loadUsers()).map((user) => user.id);
  let users = 0;
  if (ids.length > 0) {
    // Papers the engine made for them (practice, quick tests) and everything on them.
    const own = await prisma.paper.findMany({where: {forUserId: {in: ids}}, select: {id: true}});
    const ownIds = own.map((paper) => paper.id);

    await prisma.integrityEvent.deleteMany({where: {attempt: {userId: {in: ids}}}});
    await prisma.response.deleteMany({where: {attempt: {userId: {in: ids}}}});
    await prisma.attempt.deleteMany({where: {OR: [{userId: {in: ids}}, {paperId: {in: ownIds}}]}});
    await prisma.paperItem.deleteMany({where: {paperId: {in: ownIds}}});
    await prisma.paper.deleteMany({where: {id: {in: ownIds}}});
    await prisma.liveParticipant.deleteMany({where: {userId: {in: ids}}});
    await prisma.practiceSession.deleteMany({where: {userId: {in: ids}}});
    await prisma.conceptStat.deleteMany({where: {userId: {in: ids}}});
    await prisma.typeStat.deleteMany({where: {userId: {in: ids}}});
    await prisma.notification.deleteMany({where: {userId: {in: ids}}});
    await prisma.auditLog.deleteMany({where: {actorId: {in: ids}}});
    await prisma.session.deleteMany({where: {userId: {in: ids}}});
    await prisma.batchStudent.deleteMany({where: {studentId: {in: ids}}});
    await prisma.studentProfile.deleteMany({where: {userId: {in: ids}}});
    await prisma.facultyProfile.deleteMany({where: {userId: {in: ids}}});
    ({count: users} = await prisma.user.deleteMany({where: {id: {in: ids}}}));
  }
  // Sign-in audit rows for a load login that failed carry no actor.
  await prisma.auditLog.deleteMany({
    where: {
      actorId: null,
      OR: [
        {after: {path: ['loginId'], string_starts_with: PRN_PREFIX}},
        {after: {path: ['loginId'], equals: FACULTY_LOGIN}},
      ],
    },
  });
  const {count: batches} = await prisma.batch.deleteMany({where: {name: BATCH_NAME}});
  return {users, exams: exams.length, batches};
}

export async function setup({students, stream: streamCode, minutes}) {
  await cleanup();

  const stream = await prisma.stream.findUnique({where: {code: streamCode}, select: {id: true}});
  if (!stream) throw new Error(`No course with the code ${streamCode}`);
  const year = await prisma.academicYear.findFirst({
    where: {status: 'OPEN'},
    orderBy: {label: 'desc'},
    select: {id: true},
  });
  if (!year) throw new Error('No open academic year');

  // Development data has sample questions; a real bank has the college's.
  const where = {
    status: 'PUBLISHED',
    type: {in: OBJECTIVE},
    concept: {topic: {chapter: {streamId: stream.id}}},
  };
  const sample = await prisma.question.findMany({
    where: {...where, body: {startsWith: '[Sample]'}},
    take: 31,
    select: {id: true},
  });
  const questions =
    sample.length >= 10 ? sample : await prisma.question.findMany({where, take: 31, select: {id: true}});
  if (questions.length < 10) {
    throw new Error(`Only ${questions.length} published objective questions in ${streamCode}; need 10`);
  }

  const studentPassword = password();
  const facultyPassword = password();
  const [studentHash, facultyHash] = await Promise.all([argon(studentPassword), argon(facultyPassword)]);

  const faculty = await prisma.user.create({
    data: {
      role: 'FACULTY',
      loginId: FACULTY_LOGIN,
      passwordHash: facultyHash,
      faculty: {create: {facultyId: FACULTY_LOGIN, name: 'Load test teacher', batchScope: []}},
    },
    select: {id: true},
  });

  const batch = await prisma.batch.create({
    data: {name: BATCH_NAME, academicYearId: year.id, streamId: stream.id},
    select: {id: true},
  });

  for (let index = 0; index < students; index += 1) {
    const prn = prnFor(index);
    await prisma.user.create({
      data: {
        role: 'STUDENT',
        loginId: prn,
        passwordHash: studentHash,
        student: {
          create: {
            prn,
            fullName: `Load Student ${index}`,
            streamId: stream.id,
            division: 'LT',
            academicYearId: year.id,
            batches: {create: {batchId: batch.id}},
          },
        },
      },
    });
  }

  const paper = await prisma.paper.create({
    data: {
      title: 'Load test paper',
      kind: 'LIVE',
      streamId: stream.id,
      durationMin: minutes,
      totalMarks: questions.length,
      status: 'PUBLISHED',
      settings: {examScreen: true, integrity: true},
      createdById: faculty.id,
      items: {
        create: questions.map((question, position) => ({
          section: 'Q1',
          position: position + 1,
          questionId: question.id,
        })),
      },
    },
    select: {id: true},
  });

  await prisma.liveExam.create({
    data: {
      paperId: paper.id,
      code: EXAM_CODE,
      title: 'Load test exam',
      batchIds: [batch.id],
      scheduledAt: new Date(),
      state: 'LOBBY',
      rules: {warningLimit: 3, autoSubmitOnLimit: false, shuffle: true},
      createdById: faculty.id,
    },
  });

  return {studentPassword, facultyPassword, questions: questions.length};
}

async function status() {
  const [students, exam] = await Promise.all([
    prisma.user.count({where: {loginId: {startsWith: PRN_PREFIX}}}),
    prisma.liveExam.findUnique({where: {code: EXAM_CODE}, select: {state: true, id: true}}),
  ]);
  const attempts = exam
    ? await prisma.attempt.groupBy({
        by: ['status'],
        where: {liveExamId: exam.id},
        _count: {_all: true},
      })
    : [];
  return {students, exam: exam?.state ?? 'none', attempts};
}

async function main() {
  const options = args({students: '350', stream: 'SCI', minutes: '30'});
  const command = options._?.[0];

  if (command === 'setup') {
    const students = Number(options.students);
    if (!Number.isInteger(students) || students < 1 || students > 2000) {
      throw new Error('--students must be between 1 and 2000');
    }
    say(`Creating ${students} load-test students in "${BATCH_NAME}"…`);
    const made = await setup({students, stream: options.stream, minutes: Number(options.minutes)});
    say('');
    say(`  students   ${prnFor(0)} … ${prnFor(students - 1)}`);
    say(`  teacher    ${FACULTY_LOGIN}`);
    say(`  exam code  ${EXAM_CODE} (lobby open, ${made.questions} questions, ${options.minutes} min)`);
    say('');
    say('  Passwords, shown once (they are only for this test):');
    say(`    LOAD_PASSWORD=${made.studentPassword}`);
    say(`    LOAD_FACULTY_PASSWORD=${made.facultyPassword}`);
    say('');
    say('  Next: run the generator from another PC (docs/runbook/load-test.md),');
    say('  then:  node scripts/load/fixture.mjs cleanup');
  } else if (command === 'cleanup') {
    const removed = await cleanup();
    say(`Removed ${removed.users} load-test accounts, ${removed.exams} exam, ${removed.batches} batch.`);
  } else if (command === 'status') {
    say(JSON.stringify(await status()));
  } else {
    say('Usage: node scripts/load/fixture.mjs setup [--students 350] [--stream SCI] [--minutes 30]');
    say('       node scripts/load/fixture.mjs status');
    say('       node scripts/load/fixture.mjs cleanup');
    process.exitCode = 1;
  }
}

if (process.argv[1]?.endsWith('fixture.mjs')) {
  main()
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
