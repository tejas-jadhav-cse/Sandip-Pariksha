import {expect, test, type Page} from '@playwright/test';
import {LiveState, PubStatus} from '@prisma/client';
import {DEMO, db, signIn, signOut} from './helpers/auth';

/**
 * One back button everywhere (D-127).
 *
 * Every page with a parent shows the shared component (found by its test id)
 * going to that parent — a real href, never history — labelled with where it
 * goes. The exam screen and the live lobby have none.
 */

test.describe.configure({mode: 'serial'});

const MARK = '[E2E-BACK]';
let paperId = '';
let questionId = '';
let attemptId = '';
let writingId = '';
let liveId = '';
let modelId = '';

test.beforeAll(async () => {
  await cleanUp();
  const student = await db().user.findUniqueOrThrow({where: {loginId: DEMO.science.loginId}});
  const faculty = await db().user.findUniqueOrThrow({where: {loginId: DEMO.faculty.loginId}});
  const stream = await db().stream.findUniqueOrThrow({where: {code: 'SCI'}});
  const concept = await db().concept.findFirstOrThrow({where: {code: 'SCI-2.1.1'}});

  const question = await db().question.create({
    data: {
      conceptId: concept.id,
      type: 'SHORT',
      status: PubStatus.PUBLISHED,
      inPractice: false,
      body: `${MARK} Explain crawling.`,
      answerKey: null as never,
      marks: 2,
      createdById: faculty.id,
    },
  });
  questionId = question.id;

  const paper = await db().paper.create({
    data: {
      title: `${MARK} Mock test`,
      kind: 'FULL_MOCK',
      streamId: stream.id,
      totalMarks: 2,
      status: PubStatus.PUBLISHED,
      forUserId: student.id,
      settings: {examScreen: true, instantFeedback: false},
      items: {create: [{section: 'Q7', position: 1, questionId}]},
    },
  });
  paperId = paper.id;

  const attempt = await db().attempt.create({
    data: {
      userId: student.id,
      paperId,
      shuffleSeed: 77,
      status: 'SUBMITTED',
      submittedAt: new Date(),
      submitReason: 'USER',
      scoreAuto: 0,
      manualPending: true,
      responses: {create: [{questionId, answer: 'Bots follow links.', visited: true}]},
    },
  });
  attemptId = attempt.id;

  // One still being written, for the exam screen.
  const writing = await db().attempt.create({
    data: {
      userId: student.id,
      paperId,
      shuffleSeed: 78,
      deadlineAt: new Date(Date.now() + 60 * 60_000),
    },
  });
  writingId = writing.id;

  const model = await db().paper.create({
    data: {
      title: `${MARK} Model paper`,
      kind: 'MODEL',
      streamId: stream.id,
      totalMarks: 2,
      status: PubStatus.DRAFT,
      createdById: faculty.id,
      items: {create: [{section: 'Q7', position: 1, questionId}]},
    },
  });
  modelId = model.id;

  const live = await db().liveExam.create({
    data: {
      paperId: modelId,
      code: 'BCK-0E2',
      title: `${MARK} Live exam`,
      batchIds: [],
      scheduledAt: new Date(Date.now() + 60 * 60_000),
      state: LiveState.SCHEDULED,
      rules: {},
      createdById: faculty.id,
    },
  });
  liveId = live.id;
});

async function cleanUp(): Promise<void> {
  await db().liveExam.deleteMany({where: {title: {startsWith: MARK}}});
  const papers = await db().paper.findMany({where: {title: {startsWith: MARK}}});
  await db().attempt.deleteMany({where: {paperId: {in: papers.map((paper) => paper.id)}}});
  await db().paper.deleteMany({where: {id: {in: papers.map((paper) => paper.id)}}});
  await db().question.deleteMany({where: {body: {startsWith: MARK}}});
}

test.afterAll(cleanUp);

async function expectBack(page: Page, path: string, href: string | RegExp, label: string) {
  await page.goto(path);
  const back = page.getByTestId('back-button');
  await expect(back, path).toHaveCount(1);
  const link = back.getByRole('link', {name: label});
  await expect(link, path).toBeVisible();
  if (typeof href === 'string') await expect(link, path).toHaveAttribute('href', href);
  else await expect(link, path).toHaveAttribute('href', href);
}

test('faculty pages go back to their parent', async ({page}) => {
  test.slow();
  const student = await db().user.findUniqueOrThrow({where: {loginId: DEMO.science.loginId}});
  const science = await db().stream.findUniqueOrThrow({where: {code: 'SCI'}});
  const roadmap = await db().roadmapAsset.findFirst({
    where: {status: 'LIVE', chapterId: {not: null}},
  });

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await expectBack(page, `/f/students/${student.id}`, '/f/students', 'Students');
  await expectBack(page, `/f/checking/${paperId}/${questionId}`, '/f/checking', 'All submissions');
  await expectBack(page, `/f/checking/q/${questionId}`, '/f/checking', 'All submissions');
  await expectBack(page, '/f/live/new', '/f/live', 'Live exams');
  await expectBack(page, `/f/live/${liveId}`, '/f/live', 'Live exams');
  await expectBack(page, `/f/live/${liveId}/edit`, '/f/live', 'Live exams');
  await expectBack(page, `/f/papers/${modelId}`, `/f/papers?course=${science.id}`, 'Papers');
  if (roadmap) {
    await expectBack(page, `/f/roadmaps/${roadmap.id}`, /^\/f\/roadmaps\?course=/, 'All roadmaps');
  }
});

test('student pages go back to their parent', async ({page}) => {
  test.slow();
  const roadmap = await db().roadmapAsset.findFirst({
    where: {status: 'LIVE', chapterId: {not: null}},
  });

  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  // The student index is titled "Syllabus & roadmaps" (UI review), and the
  // back label names it.
  if (roadmap)
    await expectBack(page, `/s/roadmap/${roadmap.id}`, '/s/roadmap', 'Syllabus & roadmaps');
  await expectBack(page, '/s/syllabus/SCI-1', '/s/roadmap', 'Syllabus & roadmaps');
  await expectBack(page, '/s/tests/build', '/s/tests', 'Tests');
  await expectBack(page, '/s/practice/session?chapter=SCI-1', '/s/practice', 'Practice');
  await expectBack(page, '/s/search?q=html', '/s', 'Home');
  await expectBack(page, `/s/result/${attemptId}`, '/s/tests', 'Tests');
  await expectBack(page, `/s/review/${attemptId}`, `/s/result/${attemptId}`, 'Result');
});

test('the exam screen and the live lobby have no back button', async ({page}) => {
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/live/BCK-0E2');
  await expect(page.getByTestId('back-button')).toHaveCount(0);
  await page.goto(`/s/exam/${writingId}`);
  await expect(page).toHaveURL(new RegExp(`/s/exam/${writingId}`));
  await expect(page.getByTestId('back-button')).toHaveCount(0);
  await signOut(page);
});
