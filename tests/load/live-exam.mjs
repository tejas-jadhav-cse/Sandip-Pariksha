/**
 * The live-exam load test (spec §16).
 *
 * The budget it checks, from the spec's non-functional table:
 *
 *   - answer save ack  < 500 ms p95
 *   - start broadcast  < 2 s to every lobby client
 *   - failed saves     zero
 *
 * Written in Node rather than k6 or Artillery (D-65). The thing under load
 * is a Socket.IO 4 protocol: k6 speaks raw websockets and would have to
 * reimplement the handshake, the namespace and the acknowledgements, and
 * Artillery's socket.io engine is built for an older major. `socket.io-client`
 * is already a dependency and is the client the exam screen itself uses, so
 * this drives the server through exactly the path a lab PC does.
 *
 * Usage:
 *   node tests/load/live-exam.mjs                 # 100 students, 2 minutes
 *   VUS=350 MINUTES=10 node tests/load/live-exam.mjs
 *
 * It creates its own batch, students, paper and exam, and removes all of it
 * afterwards — including on Ctrl-C.
 */

/* eslint-disable no-console -- the whole point of a load test is its report */
import {createHash, randomBytes} from 'node:crypto';
import process from 'node:process';
import {PrismaClient} from '@prisma/client';
import {io} from 'socket.io-client';
import {hash} from '@node-rs/argon2';

const VUS = Number(process.env.VUS ?? 100);
const MINUTES = Number(process.env.MINUTES ?? 2);
const SAVE_EVERY_MS = Number(process.env.SAVE_EVERY_MS ?? 10_000);
const HEARTBEAT_MS = 5000;

const APP_URL = process.env.LOAD_APP_URL ?? 'http://127.0.0.1:3000';
const RT_URL = process.env.LOAD_RT_URL ?? 'http://127.0.0.1:4000';

const prisma = new PrismaClient();
const PRN_PREFIX = 'LOADVU';
const BATCH_NAME = 'Load test batch';
const EXAM_CODE = 'LOA-D01';

const say = (...parts) => console.log(...parts);

// ---------------------------------------------------------------------------
// Fixture
// ---------------------------------------------------------------------------

async function tearDown() {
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

  const users = await prisma.user.findMany({
    where: {loginId: {startsWith: PRN_PREFIX}},
    select: {id: true},
  });
  const ids = users.map((user) => user.id);
  if (ids.length > 0) {
    await prisma.integrityEvent.deleteMany({where: {attempt: {userId: {in: ids}}}});
    await prisma.response.deleteMany({where: {attempt: {userId: {in: ids}}}});
    await prisma.attempt.deleteMany({where: {userId: {in: ids}}});
    await prisma.liveParticipant.deleteMany({where: {userId: {in: ids}}});
    await prisma.session.deleteMany({where: {userId: {in: ids}}});
    await prisma.batchStudent.deleteMany({where: {studentId: {in: ids}}});
    await prisma.studentProfile.deleteMany({where: {userId: {in: ids}}});
    await prisma.user.deleteMany({where: {id: {in: ids}}});
  }
  await prisma.batch.deleteMany({where: {name: BATCH_NAME}});
}

async function setUp() {
  await tearDown();

  const stream = await prisma.stream.findUniqueOrThrow({
    where: {code: 'SCI'},
    select: {id: true},
  });
  const year = await prisma.academicYear.findFirstOrThrow({select: {id: true}});
  const faculty = await prisma.user.findUniqueOrThrow({
    where: {loginId: 'FAC-IT-007'},
    select: {id: true},
  });

  const batch = await prisma.batch.create({
    data: {name: BATCH_NAME, academicYearId: year.id, streamId: stream.id},
    select: {id: true},
  });

  // One hash for everybody: Argon2id is deliberately slow and these accounts
  // never sign in through the login form — the session row is minted below.
  const passwordHash = await hash('LoadTest@2026', {
    algorithm: 2,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  const students = [];
  for (let index = 0; index < VUS; index += 1) {
    const prn = `${PRN_PREFIX}${String(index).padStart(4, '0')}`;
    const user = await prisma.user.create({
      data: {
        role: 'STUDENT',
        loginId: prn,
        passwordHash,
        student: {
          create: {
            prn,
            fullName: `Load Student ${index}`,
            streamId: stream.id,
            division: 'A',
            academicYearId: year.id,
            batches: {create: {batchId: batch.id}},
          },
        },
      },
      select: {id: true},
    });
    students.push({userId: user.id, prn});
  }

  // A full-size paper: 31 questions is what the board's own Q1–Q6 comes to,
  // and the save payload is what is actually being measured.
  const questions = await prisma.question.findMany({
    // Seeded questions only: another spec's fixtures get deleted, and a
    // paper here holding one would make that cleanup fail.
    where: {
      status: 'PUBLISHED',
      body: {startsWith: '[Sample]'},
      concept: {topic: {chapter: {streamId: stream.id}}},
    },
    take: 31,
    select: {id: true, type: true},
  });

  const paper = await prisma.paper.create({
    data: {
      title: 'Load test paper',
      kind: 'LIVE',
      streamId: stream.id,
      durationMin: Math.max(30, MINUTES + 30),
      totalMarks: questions.length,
      status: 'PUBLISHED',
      settings: {examScreen: true, integrity: true},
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

  const exam = await prisma.liveExam.create({
    data: {
      paperId: paper.id,
      code: EXAM_CODE,
      title: 'Load test exam',
      batchIds: [batch.id],
      scheduledAt: new Date(Date.now() + 60_000),
      state: 'LOBBY',
      rules: {warningLimit: 3, autoSubmitOnLimit: false, shuffle: true},
      createdById: faculty.id,
    },
    select: {id: true, code: true},
  });

  return {exam, faculty, students, questions};
}

/**
 * A signed-in session without going through the login form.
 *
 * Argon2id times a hundred sign-ins would measure the login page, which is
 * not what is under test and is not what happens in a hall — students are
 * already signed in before the lobby opens.
 */
async function mintSession(userId) {
  const token = randomBytes(32).toString('base64url');
  await prisma.session.create({
    data: {
      id: createHash('sha256').update(token).digest('hex'),
      userId,
      expiresAt: new Date(Date.now() + 12 * 3600 * 1000),
      userAgent: 'load-test',
    },
  });
  return token;
}

// ---------------------------------------------------------------------------
// Statistics
// ---------------------------------------------------------------------------

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

const ms = (value) => `${value.toFixed(0)} ms`;

// ---------------------------------------------------------------------------
// One virtual student
// ---------------------------------------------------------------------------

function connect(url, cookie) {
  return io(`${url}/live`, {
    path: '/rt/socket.io',
    transports: ['websocket'],
    extraHeaders: {cookie: `sujc_session=${cookie}`},
    reconnection: false,
  });
}

function ask(socket, event, payload, timeoutMs = 20_000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ok: false, reason: 'timeout'}), timeoutMs);
    socket.emit(event, payload, (result) => {
      clearTimeout(timer);
      resolve(result ?? {ok: false, reason: 'no-ack'});
    });
  });
}

async function main() {
  say(`Live-exam load test · ${VUS} students · ${MINUTES} min`);
  say(`  web ${APP_URL}   realtime ${RT_URL}\n`);

  say('Setting up…');
  const {exam, faculty, students, questions} = await setUp();
  const questionIds = questions.map((question) => question.id);

  const stats = {
    joined: 0,
    joinFailed: 0,
    saves: [],
    savesFailed: 0,
    saveErrors: new Map(),
    broadcast: [],
    submitted: 0,
    submitFailed: 0,
  };

  const cookies = new Map();
  for (const student of students) cookies.set(student.userId, await mintSession(student.userId));

  // --- Everyone into the lobby ------------------------------------------
  say('Joining the lobby…');
  const sockets = [];
  const started = new Map();

  await Promise.all(
    students.map(async (student) => {
      const socket = connect(RT_URL, cookies.get(student.userId));
      sockets.push(socket);

      await new Promise((resolve) => {
        socket.once('connect', resolve);
        socket.once('connect_error', resolve);
        setTimeout(resolve, 30_000);
      });

      socket.on('exam:started', (payload) => {
        started.set(student.userId, {at: Date.now(), attemptId: payload.attemptId});
      });

      const result = await ask(socket, 'lobby:join', {
        code: exam.code,
        device: {ua: 'load-test', screen: '1366x768', lab: 'Load lab'},
      });

      if (result?.ok) stats.joined += 1;
      else stats.joinFailed += 1;
    }),
  );

  say(`  in the lobby: ${stats.joined}   refused: ${stats.joinFailed}`);
  if (stats.joined === 0) throw new Error('nobody reached the lobby');

  // --- The teacher starts -------------------------------------------------
  say('Starting the exam…');
  const facultyCookie = await mintSession(faculty.id);
  const facultySocket = connect(RT_URL, facultyCookie);
  await new Promise((resolve) => {
    facultySocket.once('connect', resolve);
    setTimeout(resolve, 20_000);
  });
  await ask(facultySocket, 'faculty:watch', {liveExamId: exam.id});

  const startedAt = Date.now();
  await ask(facultySocket, 'exam:start', {liveExamId: exam.id}, 120_000);

  // Give the per-socket fan-out time to land on every student.
  const deadline = Date.now() + 30_000;
  while (started.size < stats.joined && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  for (const entry of started.values()) stats.broadcast.push(entry.at - startedAt);

  say(`  paper opened on ${started.size} of ${stats.joined} screens`);

  // --- Writing ------------------------------------------------------------
  say(`Writing for ${MINUTES} minutes…`);
  const until = Date.now() + MINUTES * 60_000;

  await Promise.all(
    students.map(async (student, index) => {
      const begun = started.get(student.userId);
      if (!begun) return;

      const socket = sockets[index];
      const cookie = cookies.get(student.userId);

      await ask(socket, 'exam:join', {liveExamId: exam.id});

      const beat = setInterval(() => {
        if (socket.connected) {
          socket.emit('heartbeat', {
            answered: 0,
            total: questionIds.length,
            currentSection: 'Q1',
            fullscreen: true,
          });
        }
      }, HEARTBEAT_MS);

      // Stagger, so a hundred students do not save on the same tick — a real
      // hall does not, and a thundering herd would measure the wrong thing.
      await new Promise((resolve) => setTimeout(resolve, Math.random() * SAVE_EVERY_MS));

      let n = 0;
      while (Date.now() < until) {
        const questionId = questionIds[n % questionIds.length];
        const at = Date.now();
        try {
          const response = await fetch(`${APP_URL}/api/attempts/${begun.attemptId}/save`, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              origin: APP_URL,
              cookie: `sujc_session=${cookie}`,
            },
            body: JSON.stringify({
              answers: [
                {
                  questionId,
                  answer: {kind: 'text', value: `load answer ${n}`},
                  visited: true,
                  timeSpentS: 8,
                },
              ],
            }),
          });

          if (response.ok) {
            stats.saves.push(Date.now() - at);
          } else {
            stats.savesFailed += 1;
            const key = String(response.status);
            stats.saveErrors.set(key, (stats.saveErrors.get(key) ?? 0) + 1);
          }
          await response.arrayBuffer();
        } catch (error) {
          stats.savesFailed += 1;
          const key = error?.cause?.code ?? error?.message ?? 'error';
          stats.saveErrors.set(key, (stats.saveErrors.get(key) ?? 0) + 1);
        }

        n += 1;
        await new Promise((resolve) => setTimeout(resolve, SAVE_EVERY_MS));
      }

      clearInterval(beat);

      const submit = await fetch(`${APP_URL}/api/attempts/${begun.attemptId}/submit`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: APP_URL,
          cookie: `sujc_session=${cookie}`,
        },
        body: JSON.stringify({}),
      });
      if (submit.ok) stats.submitted += 1;
      else stats.submitFailed += 1;
      await submit.arrayBuffer();
    }),
  );

  for (const socket of sockets) socket.close();
  facultySocket.close();

  // --- The report ---------------------------------------------------------
  const saves = stats.saves;
  const p95 = percentile(saves, 95);
  const broadcastP95 = percentile(stats.broadcast, 95);
  const budgetSave = p95 < 500;
  const budgetBroadcast = broadcastP95 < 2000;
  const budgetFailures = stats.savesFailed === 0;

  say('\n─────────────────────────────────────────────');
  say(`Students          ${VUS} · in lobby ${stats.joined} · started ${started.size}`);
  say(`Saves             ${saves.length} ok · ${stats.savesFailed} failed`);
  if (stats.saveErrors.size > 0) {
    say(`  failures        ${[...stats.saveErrors].map(([k, v]) => `${k}×${v}`).join(', ')}`);
  }
  say(
    `Save latency      p50 ${ms(percentile(saves, 50))} · p95 ${ms(p95)} · p99 ${ms(percentile(saves, 99))} · max ${ms(Math.max(0, ...saves))}`,
  );
  say(
    `Start broadcast   p50 ${ms(percentile(stats.broadcast, 50))} · p95 ${ms(broadcastP95)} · max ${ms(Math.max(0, ...stats.broadcast))}`,
  );
  say(`Submitted         ${stats.submitted} ok · ${stats.submitFailed} failed`);
  say('');
  say(`  save p95 < 500 ms      ${budgetSave ? 'PASS' : 'FAIL'}`);
  say(`  broadcast < 2 s        ${budgetBroadcast ? 'PASS' : 'FAIL'}`);
  say(`  zero failed saves      ${budgetFailures ? 'PASS' : 'FAIL'}`);
  say('─────────────────────────────────────────────\n');

  say('Cleaning up…');
  await tearDown();
  await prisma.$disconnect();

  process.exit(budgetSave && budgetBroadcast && budgetFailures ? 0 : 1);
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    void tearDown()
      .catch(() => undefined)
      .finally(() => process.exit(130));
  });
}

main().catch(async (error) => {
  console.error(error);
  await tearDown().catch(() => undefined);
  await prisma.$disconnect();
  process.exit(1);
});
