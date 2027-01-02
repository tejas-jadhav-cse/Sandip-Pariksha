import {type BrowserContext, type Page, expect, test} from '@playwright/test';
import {hashPassword} from '../../lib/auth/password';
import {DEMO, db, signIn} from './helpers/auth';
import {emulateFullscreen} from './helpers/fullscreen';

/**
 * A live exam, with four browsers (spec §15, §16).
 *
 * This is the scenario the whole milestone exists for, and the only one that
 * cannot be checked any other way: three students waiting in a lobby, a
 * teacher starting them together, a fourth arriving too late, one losing the
 * network, one earning three warnings, and a control room that has to agree
 * with all of it afterwards.
 *
 * It builds its own batch, students, paper and exam rather than borrowing the
 * seed's. Four students have to be in one batch and absent from every other
 * spec's expectations, and an exam that starts has to not be the exam another
 * spec is reading. Everything is removed again in `afterAll`.
 *
 * Needs the realtime server (playwright.config.ts starts one if port 4000 is
 * free) and does not need the worker: this exam ends when the teacher ends it.
 */

test.describe.configure({mode: 'serial'});

const PASSWORD = 'LiveE2E@2026';
const PRNS = ['E2ELIVE001', 'E2ELIVE002', 'E2ELIVE003', 'E2ELIVE004'] as const;

let examId = '';
let examCode = '';
let userIds: string[] = [];

test.beforeAll(async () => {
  await cleanUp();

  const stream = await db().stream.findUniqueOrThrow({
    where: {code: 'SCI'},
    select: {id: true},
  });
  const year = await db().academicYear.findFirstOrThrow({select: {id: true}});
  const faculty = await db().user.findUniqueOrThrow({
    where: {loginId: DEMO.faculty.loginId},
    select: {id: true},
  });

  const batch = await db().batch.create({
    data: {name: 'E2E live exam batch', academicYearId: year.id, streamId: stream.id},
    select: {id: true},
  });

  const passwordHash = await hashPassword(PASSWORD);
  for (const [index, prn] of PRNS.entries()) {
    const user = await db().user.create({
      data: {
        role: 'STUDENT',
        loginId: prn,
        passwordHash,
        student: {
          create: {
            prn,
            fullName: `Live Candidate ${index + 1}`,
            streamId: stream.id,
            division: 'A',
            academicYearId: year.id,
            batches: {create: {batchId: batch.id}},
          },
        },
      },
      select: {id: true},
    });
    userIds.push(user.id);
  }

  // Four one-mark fill-in-the-blanks: enough for a palette, a progress count
  // and a Q1–Q6 score, and short enough that a student can finish it in a
  // test. The paper engine's own correctness is unit-tested (spec §16).
  // Not another spec's fixtures: the question-bank spec publishes its own
  // and then deletes them, and a paper here holding one would make that
  // cleanup fail on a foreign key.
  const questions = await db().question.findMany({
    where: {
      type: 'FIB',
      status: 'PUBLISHED',
      body: {startsWith: '[Sample]'},
      concept: {topic: {chapter: {streamId: stream.id}}},
    },
    take: 4,
    select: {id: true},
  });
  expect(questions.length, 'the seed must have four published Q1 questions').toBe(4);

  const paper = await db().paper.create({
    data: {
      title: 'E2E live exam paper',
      kind: 'LIVE',
      streamId: stream.id,
      durationMin: 45,
      totalMarks: 4,
      status: 'PUBLISHED',
      settings: {examScreen: true, integrity: true, warningLimit: 3, autoSubmitOnLimit: true},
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

  const exam = await db().liveExam.create({
    data: {
      paperId: paper.id,
      code: 'eee-test-qvx',
      title: 'E2E live exam',
      batchIds: [batch.id],
      scheduledAt: new Date(Date.now() + 10 * 60_000),
      state: 'LOBBY',
      rules: {warningLimit: 3, autoSubmitOnLimit: true, shuffle: true, releaseAnswers: false},
      createdById: faculty.id,
    },
    select: {id: true, code: true},
  });
  examId = exam.id;
  examCode = exam.code;
});

test.afterAll(async () => {
  await cleanUp();
});

async function cleanUp(): Promise<void> {
  const exams = await db().liveExam.findMany({
    where: {code: 'eee-test-qvx'},
    select: {id: true, paperId: true},
  });
  for (const exam of exams) {
    await db().integrityEvent.deleteMany({where: {attempt: {liveExamId: exam.id}}});
    await db().response.deleteMany({where: {attempt: {liveExamId: exam.id}}});
    await db().attempt.deleteMany({where: {liveExamId: exam.id}});
    await db().liveParticipant.deleteMany({where: {liveExamId: exam.id}});
    await db().liveExam.delete({where: {id: exam.id}});
    await db().paperItem.deleteMany({where: {paperId: exam.paperId}});
    await db()
      .paper.delete({where: {id: exam.paperId}})
      .catch(() => undefined);
  }

  const users = await db().user.findMany({
    where: {loginId: {in: [...PRNS]}},
    select: {id: true},
  });
  const ids = users.map((user) => user.id);
  if (ids.length > 0) {
    await db().integrityEvent.deleteMany({where: {attempt: {userId: {in: ids}}}});
    await db().response.deleteMany({where: {attempt: {userId: {in: ids}}}});
    await db().attempt.deleteMany({where: {userId: {in: ids}}});
    await db().liveParticipant.deleteMany({where: {userId: {in: ids}}});
    await db().session.deleteMany({where: {userId: {in: ids}}});
    await db().batchStudent.deleteMany({where: {studentId: {in: ids}}});
    await db().studentProfile.deleteMany({where: {userId: {in: ids}}});
    await db().user.deleteMany({where: {id: {in: ids}}});
  }
  await db().batch.deleteMany({where: {name: 'E2E live exam batch'}});
  userIds = [];
}

/** A signed-in page of its own, so four students really are four browsers. */
async function studentPage(context: BrowserContext, prn: string): Promise<Page> {
  const page = await context.newPage();
  await signIn(page, prn, PASSWORD);
  return page;
}

const presentTile = (page: Page) => page.getByText(/^Present\d+$/);

test.describe('a live exam', () => {
  test('runs from lobby to report across four browsers', async ({browser}) => {
    test.slow();

    const facultyContext = await browser.newContext();
    const faculty = await facultyContext.newPage();
    await signIn(faculty, DEMO.faculty.loginId, DEMO.faculty.password);

    // --- Three students wait in the lobby ---------------------------------
    const contexts: BrowserContext[] = [];
    const students: Page[] = [];
    for (const prn of PRNS.slice(0, 3)) {
      const context = await browser.newContext();
      await emulateFullscreen(context);
      contexts.push(context);
      students.push(await studentPage(context, prn));
    }

    // v2 §5: in by the code, through the instructions, into the lobby.
    for (const page of students) {
      await page.goto(`/join/${examCode}`);
      await expect(page).toHaveURL(/\/instructions$/, {timeout: 30_000});
      await page.getByRole('checkbox', {name: /I have read and will follow/}).click();
      await page.getByRole('button', {name: 'Go to lobby'}).click();
      await expect(page.getByText(/In the lobby/)).toBeVisible({timeout: 30_000});
    }

    await faculty.goto(`/f/live/${examId}`);
    await expect(presentTile(faculty)).toHaveText('Present3', {timeout: 30_000});
    await expect(faculty.getByText(/^Absent\d+$/)).toBeVisible();

    // --- The teacher starts them together ---------------------------------
    await faculty.getByRole('button', {name: 'Start exam for 3 present'}).click();
    await faculty.getByRole('dialog').getByRole('button', {name: 'Start now'}).click();

    for (const page of students) {
      await page.waitForURL(/\/s\/exam\/[a-z0-9]+$/, {timeout: 60_000});
      // Straight to the paper: a live exam has no instructions page, because
      // every screen in the hall must turn over at the same moment (§15).
      await expect(page.getByRole('heading', {name: /^Question /})).toBeVisible();
      // In full screen (emulated), so the paper is not hidden (Phase 2 G1).
      await expect(page.getByRole('button', {name: 'Back to full screen'})).toHaveCount(0);
    }

    const attemptIds = students.map((page) => page.url().split('/').pop()!);
    expect(new Set(attemptIds).size).toBe(3);

    // --- The fourth arrives too late --------------------------------------
    const lateContext = await browser.newContext();
    contexts.push(lateContext);
    const late = await studentPage(lateContext, PRNS[3]);
    await late.goto(`/s/live/${examCode}`);
    await expect(late.getByText(/late (entry|joining) is(n't| not) allowed/i)).toBeVisible({
      timeout: 30_000,
    });
    expect(
      await db().attempt.count({where: {liveExamId: examId, userId: userIds[3]}}),
      'a latecomer must not be given a paper',
    ).toBe(0);

    // --- Student 1 answers, and the control room sees it ------------------
    await students[0]!.getByLabel('Answer to Q1').fill('first answer');
    await students[0]!.getByRole('button', {name: 'Submit', exact: true}).click();
    await expect
      .poll(async () => (await faculty.getByText(/1 \/ 4 answered/).count()) > 0, {
        timeout: 30_000,
        message: 'the live progress table must follow the heartbeat',
      })
      .toBe(true);

    // --- The teacher gives everyone five more minutes ---------------------
    // Confirmed in a dialog (5 minutes is the default), then a toast.
    const before = await clockOf(students[0]!);
    await faculty.getByRole('button', {name: 'Extend time'}).click();
    await faculty.getByRole('dialog').getByRole('button', {name: 'Add 5 min'}).click();
    await expect(faculty.getByText(/Added 5 min for everybody still writing/).first()).toBeVisible({
      timeout: 20_000,
    });
    await expect
      .poll(async () => (await clockOf(students[0]!)) > before + 240, {timeout: 20_000})
      .toBe(true);

    // --- Student 2 loses the network and comes back with time intact ------
    const lost = students[1]!;
    const beforeDrop = await clockOf(lost);
    await lost.context().setOffline(true);
    await lost.waitForTimeout(3000);
    await lost.context().setOffline(false);
    await expect
      .poll(
        async () => {
          const row = await db().liveParticipant.findFirst({
            where: {liveExamId: examId, userId: userIds[1]},
            select: {status: true},
          });
          return row?.status;
        },
        {timeout: 40_000, message: 'a reconnecting student goes back to writing'},
      )
      .toBe('WRITING');
    const afterDrop = await clockOf(lost);
    expect(
      Math.abs(afterDrop - (beforeDrop - 3)),
      'the clock keeps running while they are away, and no more',
    ).toBeLessThan(15);

    // --- Student 3 earns three warnings and is submitted ------------------
    // Real full-screen exits are unreliable headless, so this posts the same
    // events the client posts. The rule under test is the server's, and the
    // feed it reaches is the control room's.
    const flagged = students[2]!;
    for (let n = 1; n <= 3; n += 1) {
      const outcome = await flagged.evaluate(async (id) => {
        const response = await fetch(`/api/attempts/${id}/events`, {
          method: 'POST',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify({type: 'FULLSCREEN_EXIT'}),
        });
        return response.json();
      }, attemptIds[2]!);
      expect(outcome.warnings).toBe(n);
      expect(outcome.autoSubmitted).toBe(n === 3);
    }

    const autoSubmitted = await db().attempt.findUniqueOrThrow({
      where: {id: attemptIds[2]!},
      select: {status: true, submitReason: true},
    });
    expect(autoSubmitted.status).toBe('SUBMITTED');
    expect(autoSubmitted.submitReason).toBe('WARNING_LIMIT');

    // The feed is fed from the web process through Redis (D-64).
    await expect(faculty.getByText(/Live Candidate 3/).first()).toBeVisible({timeout: 30_000});

    // --- The teacher ends it for everyone ---------------------------------
    await faculty.getByRole('button', {name: 'End exam for all'}).click();
    await faculty.getByRole('dialog').getByRole('button', {name: /End/}).click();

    for (const page of [students[0]!, students[1]!]) {
      await page.waitForURL(/\/s\/result\/[a-z0-9]+$/, {timeout: 60_000});
      await expect(page.getByRole('heading', {name: 'Paper submitted'})).toBeVisible();
    }

    // --- The report agrees with all of it ---------------------------------
    const attempts = await db().attempt.findMany({
      where: {liveExamId: examId},
      select: {userId: true, status: true, submitReason: true, scoreAuto: true},
    });
    expect(attempts).toHaveLength(3);
    expect(attempts.every((attempt) => attempt.status === 'SUBMITTED')).toBe(true);
    expect(attempts.filter((a) => a.submitReason === 'WARNING_LIMIT')).toHaveLength(1);
    expect(attempts.filter((a) => a.submitReason === 'FACULTY_END')).toHaveLength(2);
    // Q1 is auto-checked, so every paper has a score the moment it closes.
    expect(attempts.every((attempt) => attempt.scoreAuto !== null)).toBe(true);

    const exam = await db().liveExam.findUniqueOrThrow({
      where: {id: examId},
      select: {state: true, endedAt: true},
    });
    expect(exam.state).toBe('ENDED');
    expect(exam.endedAt).not.toBeNull();

    await expect(faculty.getByRole('heading', {name: 'Export'})).toBeVisible({timeout: 30_000});
    // The results are in the page, not only in the exports (spec §12.3).
    await expect(faculty.getByRole('heading', {name: /^Results · 3$/})).toBeVisible({
      timeout: 30_000,
    });
    await expect(faculty.getByRole('heading', {name: /^Absent · 1$/})).toBeVisible();

    const workbook = await faculty.request.get(`/api/live/${examId}/export.xlsx`);
    expect(workbook.ok()).toBe(true);
    expect(workbook.headers()['content-type']).toContain('spreadsheetml');

    const pdf = await faculty.request.get(`/api/live/${examId}/export.pdf`);
    expect(pdf.ok()).toBe(true);
    expect(pdf.headers()['content-type']).toContain('pdf');

    // Q1 only, so nothing waits for a teacher: the report is ready at once and
    // the dashboard and the reports page both offer it (D-173).
    await faculty.goto('/f/reports');
    const row = faculty.getByRole('row').filter({hasText: 'E2E live exam'}).first();
    await expect(row.getByText('Ready', {exact: true})).toBeVisible();
    await expect(row.getByRole('link', {name: 'Download PDF'})).toBeVisible();
    await faculty.goto('/f');
    await expect(faculty.getByRole('heading', {name: 'Live exam reports'})).toBeVisible();

    // One answer waiting for a mark, and there is no report until it has one.
    const held = await db().attempt.findFirstOrThrow({where: {liveExamId: examId}});
    await db().attempt.update({where: {id: held.id}, data: {manualPending: true}});
    expect((await faculty.request.get(`/api/live/${examId}/export.pdf`)).status()).toBe(409);
    await faculty.goto('/f/reports');
    await expect(row.getByText('1 paper to check')).toBeVisible();
    await expect(row.getByRole('link', {name: 'Download PDF'})).toHaveCount(0);
    await db().attempt.update({where: {id: held.id}, data: {manualPending: false}});

    for (const context of [...contexts, facultyContext]) await context.close();
  });
});

/** Seconds left on a student's own clock, read off the exam screen. */
async function clockOf(page: Page): Promise<number> {
  const text = await page.getByRole('timer').innerText();
  const [h, m, s] = text
    .replace(/[^\d:]/g, '')
    .split(':')
    .map(Number);
  return (h ?? 0) * 3600 + (m ?? 0) * 60 + (s ?? 0);
}
