import {type Page, expect, test} from '@playwright/test';
import {LiveState, PaperKind, PubStatus} from '@prisma/client';
import Redis from 'ioredis';
import {DEMO, db, signIn} from './helpers/auth';

/**
 * Joining a live exam with a code (v2 §5): typed and by link, signed in and
 * signed out; a wrong code, another course's code and a started exam all get
 * the right message; the instructions box is required; the rate limit bites.
 */

test.describe.configure({mode: 'serial'});

const CODE = 'qqq-jump-zzz';
const TITLE = 'E2E join · Unit Test 2 — IT';
let examId = '';
let paperId = '';

async function aaravId() {
  return (await db().user.findUniqueOrThrow({where: {loginId: DEMO.science.loginId}})).id;
}

async function clearRate(userId: string) {
  const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');
  await redis.del(`rate:join:user:${userId}`);
  await redis.quit();
}

test.beforeAll(async () => {
  const userId = await aaravId();
  const batch = await db().batchStudent.findFirstOrThrow({where: {studentId: userId}});
  const source = await db().paper.findFirstOrThrow({
    where: {kind: PaperKind.FULL_MOCK, stream: {code: 'SCI'}, items: {some: {}}},
    select: {
      streamId: true,
      items: {select: {section: true, position: true, questionId: true, orGroup: true}},
    },
  });
  await db().liveExam.deleteMany({where: {code: CODE}});
  const paper = await db().paper.create({
    data: {
      title: TITLE,
      kind: PaperKind.LIVE,
      streamId: source.streamId,
      durationMin: 150,
      totalMarks: 80,
      status: PubStatus.PUBLISHED,
      settings: {examScreen: true, integrity: true},
      items: {create: source.items},
    },
  });
  paperId = paper.id;
  const faculty = await db().user.findUniqueOrThrow({where: {loginId: DEMO.faculty.loginId}});
  const exam = await db().liveExam.create({
    data: {
      paperId,
      code: CODE,
      title: TITLE,
      batchIds: [batch.batchId],
      scheduledAt: new Date(Date.now() + 10 * 60_000),
      state: LiveState.LOBBY,
      rules: {},
      createdById: faculty.id,
    },
  });
  examId = exam.id;
  await clearRate(userId);
});

test.afterAll(async () => {
  await db().liveParticipant.deleteMany({where: {liveExamId: examId}});
  await db().liveExam.deleteMany({where: {id: examId}});
  await db().paperItem.deleteMany({where: {paperId}});
  await db().paper.deleteMany({where: {id: paperId}});
  await clearRate(await aaravId());
});

async function throughInstructions(page: Page) {
  await expect(page).toHaveURL(new RegExp(`/s/live/${CODE}/instructions$`), {timeout: 30_000});
  await expect(page.getByRole('heading', {name: TITLE})).toBeVisible();
  const go = page.getByRole('button', {name: 'Go to lobby'});
  // The box is required.
  await expect(go).toBeDisabled();
  await page.getByRole('checkbox', {name: /I have read and will follow/}).click();
  await go.click();
  await expect(page).toHaveURL(new RegExp(`/s/live/${CODE}$`), {timeout: 30_000});
}

test('a typed code, any case and no dashes, leads through the instructions to the lobby', async ({
  page,
}) => {
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/live');
  await expect(page.getByRole('heading', {name: 'Join a live exam'})).toBeVisible();
  // Today's list knows this exam.
  await expect(page.getByText(TITLE)).toBeVisible();

  const join = page.getByRole('button', {name: 'Join', exact: true}).first();
  const box = page.getByPlaceholder('Enter test code');
  await box.fill('QQQJUMP');
  await expect(join).toBeDisabled();
  await box.fill('QQQJUMPZZZ');
  await expect(join).toBeEnabled();
  await join.click();
  await throughInstructions(page);
});

test('the lobby cannot be reached without the instructions', async ({browser}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await db().liveParticipant.deleteMany({where: {liveExamId: examId}});
  await page.goto(`/s/live/${CODE}`);
  await expect(page).toHaveURL(/\/instructions$/);
  await context.close();
});

test('a link works signed in', async ({page}) => {
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto(`/join/${CODE}`);
  await throughInstructions(page);
});

test('a link works signed out: sign in on the page, keep the code', async ({page}) => {
  await page.goto(`/join/${CODE}`);
  await expect(page.getByRole('heading', {name: `Sign in to join ${TITLE}`})).toBeVisible();
  await page.getByRole('textbox', {name: /PRN or faculty ID/}).fill(DEMO.science.loginId);
  await page.getByRole('textbox', {name: /^Password/}).fill(DEMO.science.password);
  await page.getByRole('button', {name: 'Sign in', exact: true}).click();
  await throughInstructions(page);
});

test('sign-in offers the code box', async ({page}) => {
  await page.goto('/login');
  await page.getByRole('link', {name: 'Have a test code?'}).click();
  await expect(page).toHaveURL(/\/join$/);
  const next = page.getByRole('button', {name: 'Continue'});
  // Typed before hydration, a controlled box is reset; type until it sticks.
  await expect(async () => {
    await page.getByPlaceholder('Enter test code').fill(CODE.toUpperCase());
    await expect(next).toBeEnabled({timeout: 1_000});
  }).toPass({timeout: 30_000});
  await next.click();
  await expect(page).toHaveURL(new RegExp(`/join/${CODE}$`));
});

const NOMATCH = "That code doesn't match an exam you can join.";

test('a wrong code and another course’s code get the same message', async ({page, browser}) => {
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/live');
  await page.getByPlaceholder('Enter test code').fill('abc-defg-hjk');
  await page.getByRole('button', {name: 'Join', exact: true}).first().click();
  await expect(page.getByText(NOMATCH)).toBeVisible();

  const context = await browser.newContext();
  const commerce = await context.newPage();
  await signIn(commerce, DEMO.commerce.loginId, DEMO.commerce.password);
  await commerce.goto(`/join/${CODE}`);
  await expect(commerce.getByText(NOMATCH)).toBeVisible();
  await context.close();
});

test('an exam that has started refuses a newcomer at the code', async ({page}) => {
  await db().liveParticipant.deleteMany({where: {liveExamId: examId}});
  await db().liveExam.update({where: {id: examId}, data: {state: LiveState.LIVE}});
  try {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s/live');
    await page.getByPlaceholder('Enter test code').fill(CODE);
    await page.getByRole('button', {name: 'Join', exact: true}).first().click();
    await expect(
      page.getByText("This exam has already started. Late joining isn't allowed."),
    ).toBeVisible();
  } finally {
    await db().liveExam.update({where: {id: examId}, data: {state: LiveState.LOBBY}});
  }
});

test('ten tries a minute, then the rate limit', async ({page}) => {
  await clearRate(await aaravId());
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/live');
  const box = page.getByPlaceholder('Enter test code');
  const join = page.getByRole('button', {name: 'Join', exact: true}).first();
  for (let i = 0; i < 10; i += 1) {
    await box.fill(`abc-defg-hj${'abcdefghjk'[i]}`);
    await join.click();
    await expect(page.getByText(NOMATCH)).toBeVisible();
  }
  await box.fill(CODE);
  await join.click();
  await expect(page.getByText('Too many tries. Wait a minute and try again.')).toBeVisible();
});
