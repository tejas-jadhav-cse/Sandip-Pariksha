import {expect, test} from '@playwright/test';
import {DEMO, db, signIn} from './helpers/auth';

/**
 * Checking one bank question across several students' papers (D-61).
 *
 * The case the by-paper view cannot serve: three students sat three
 * generated mocks, which are three different papers, and the only thing they
 * have in common is a question. It has to appear once, with three answers
 * behind it.
 */

test.describe.configure({mode: 'serial'});

/** Three attempts on three papers, all answering the same Q7 question. */
let sharedQuestionId = '';
const attemptIds: string[] = [];

test('three mocks sharing a Q7 question show it once, with three answers', async ({page}) => {
  test.slow();

  const student = await db().user.findUnique({
    where: {loginId: DEMO.science.loginId},
    select: {id: true},
  });

  // Its own Q7 question, created here and deleted afterwards. This file
  // counts the answers to one bank question, and every question in the
  // seeded bank already carries answers from the other specs' mocks —
  // which is the feature working, and useless as a fixture.
  const concept = await db().concept.findFirst({
    where: {topic: {chapter: {stream: {code: 'SCI'}}}},
    select: {id: true},
  });
  expect(concept).not.toBeNull();

  const question = await db().question.create({
    data: {
      conceptId: concept!.id,
      type: 'SHORT',
      status: 'PUBLISHED',
      body: '[Fixture] By-question checking: explain crawling in one line.',
      answerKey: null as never,
      marks: 2,
      modelAnswer: 'Crawling is how a search engine discovers pages.',
      markingPoints: ['Mentions discovery — 1', 'Mentions a search engine — 1'],
      createdById: (
        await db().user.findUniqueOrThrow({
          where: {loginId: DEMO.faculty.loginId},
          select: {id: true},
        })
      ).id,
    },
    select: {id: true, marks: true},
  });
  sharedQuestionId = question.id;

  const stream = await db().stream.findUnique({where: {code: 'SCI'}, select: {id: true}});

  // Three separate papers, as three generated mocks really are, each with the
  // same bank question in its Q7.
  for (let index = 0; index < 3; index += 1) {
    const paper = await db().paper.create({
      data: {
        title: `By-question fixture ${index + 1}`,
        kind: 'FULL_MOCK',
        streamId: stream!.id,
        totalMarks: question.marks,
        status: 'PUBLISHED',
        forUserId: student!.id,
        settings: {examScreen: true, instantFeedback: false},
        items: {create: [{section: 'Q7', position: 1, questionId: sharedQuestionId}]},
      },
      select: {id: true},
    });

    const attempt = await db().attempt.create({
      data: {
        userId: student!.id,
        paperId: paper.id,
        shuffleSeed: 1000 + index,
        status: 'SUBMITTED',
        submittedAt: new Date(),
        submitReason: 'USER',
        scoreAuto: 0,
        manualPending: true,
        responses: {
          create: [
            {
              questionId: sharedQuestionId,
              answer: `Answer from student paper ${index + 1}.`,
              visited: true,
            },
          ],
        },
      },
      select: {id: true},
    });
    attemptIds.push(attempt.id);
  }

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/checking');

  // By question is the default view.
  await expect(page.getByRole('link', {name: 'By question'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'By paper'})).toBeVisible();

  await page.goto(`/f/checking/q/${sharedQuestionId}`);

  // One question, three answers behind it — not three cards.
  await expect(page.getByText(/^ANSWER \d+ OF 3/)).toBeVisible();
  // Exact: the sidebar lists other questions as "N checked" and "All\n  // checked", so a loose match here depends on no other question in the
  // database having been marked — which is not something this spec controls.
  await expect(page.getByText('Checked', {exact: true})).toBeVisible();
  await expect(page.getByText('0 of 3')).toBeVisible();
});

/** How many of the three answers carry a mark, as rows or packed (v2 §7). */
async function checkedCount(): Promise<number> {
  const rows = await db().response.count({
    where: {questionId: sharedQuestionId, attemptId: {in: attemptIds}, checkedAt: {not: null}},
  });
  const packed = (
    await db().attempt.findMany({where: {id: {in: attemptIds}}, select: {answers: true}})
  ).filter((attempt) =>
    ((attempt.answers ?? []) as {q: string; at?: string}[]).some(
      (answer) => answer.q === sharedQuestionId && answer.at,
    ),
  ).length;
  return rows + packed;
}

test('marking walks all three without leaving the question', async ({page}) => {
  test.slow();

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);

  for (let index = 0; index < 3; index += 1) {
    await page.goto(`/f/checking/q/${sharedQuestionId}`);
    if ((await page.getByText(/^ANSWER \d+ OF 3/).count()) === 0) break;

    await page.getByRole('radio', {name: 'Give 2', exact: true}).click();
    // Wait for the mark to be stored, not for "a POST": leaving an answer
    // also releases its lock with a POST (D-143), which can answer first,
    // and navigating away mid-save loses the mark.
    const before = await checkedCount();
    await page.getByRole('button', {name: /^Save /}).click();
    await expect.poll(checkedCount, {timeout: 30_000}).toBe(before + 1);
  }

  // A finished paper's answers are packed into the attempt (v2 §7), so a
  // checked answer is either still a row or an entry with a check time.
  const rows = await db().response.count({
    where: {questionId: sharedQuestionId, attemptId: {in: attemptIds}, checkedAt: {not: null}},
  });
  const packed = (
    await db().attempt.findMany({where: {id: {in: attemptIds}}, select: {answers: true}})
  ).filter((attempt) =>
    ((attempt.answers ?? []) as {q: string; at?: string}[]).some(
      (answer) => answer.q === sharedQuestionId && answer.at,
    ),
  ).length;
  expect(rows + packed).toBe(3);

  // Each of the three papers is finished, and each student has a total.
  for (const attemptId of attemptIds) {
    const attempt = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {manualPending: true, scoreTotal: true},
    });
    expect(attempt?.manualPending).toBe(false);
    expect(attempt?.scoreTotal).not.toBeNull();
  }
});

test('the filters narrow the queue and live in the URL', async ({page}) => {
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);

  const commerce = await db().stream.findUnique({where: {code: 'COM'}, select: {id: true}});
  await page.goto(`/f/checking?stream=${commerce!.id}`);

  // The fixtures above are Science, so a Commerce filter must not show them.
  await expect(page.getByText('By-question fixture')).toHaveCount(0);
});

test.afterAll(async () => {
  // These fixtures are built by hand, so they are cleared by hand.
  if (attemptIds.length === 0) return;
  const attempts = await db().attempt.findMany({
    where: {id: {in: attemptIds}},
    select: {paperId: true},
  });
  await db().response.deleteMany({where: {attemptId: {in: attemptIds}}});
  await db().attempt.deleteMany({where: {id: {in: attemptIds}}});
  await db().paperItem.deleteMany({
    where: {paperId: {in: attempts.map((attempt) => attempt.paperId)}},
  });
  await db().paper.deleteMany({where: {id: {in: attempts.map((attempt) => attempt.paperId)}}});
  await db().question.deleteMany({where: {id: sharedQuestionId}});
});
