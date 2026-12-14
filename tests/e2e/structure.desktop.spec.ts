import {expect, test} from '@playwright/test';
import {DEMO, db, signIn, signOut} from './helpers/auth';

/**
 * School › Class › Course › Subject › Chapter (M10A §2.1, §7.0).
 *
 * Two things are worth a browser here. One is that a teacher can shape the
 * tree at all. The other matters more: **a second subject under the same
 * course must not leak into the first one's work.** Until the context bar
 * lands, Syllabus and the Question bank pick a course and use its first
 * subject, and the whole safety of that rests on their queries being scoped
 * by subject rather than by course — which is exactly the kind of thing that
 * looks right in a diff and is wrong in a database.
 */

test.describe.configure({mode: 'serial'});

const COURSE = {name: 'Probe Arts', code: 'PROBEARTS'};
const SUBJECT = 'Probe History';
const CHAPTER = {number: 1, name: 'Probe chapter of another subject'};

test.afterAll(async () => {
  // Cascades through the probe course's subjects and chapters.
  await db().stream.deleteMany({where: {code: COURSE.code}});
});

test('a teacher can add a course, a subject and a chapter', async ({page}) => {
  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/structure');
  await expect(page.getByRole('heading', {name: 'Structure'})).toBeVisible();

  // The seeded tree, by its new names.
  await expect(page.getByText('Sandip University Junior College')).toBeVisible();
  await expect(page.getByText('12th', {exact: true})).toBeVisible();
  await expect(page.getByText('Science', {exact: true}).first()).toBeVisible();
  await expect(page.getByText('Information Technology').first()).toBeVisible();

  // The last "Add a course" belongs to the 12th, which is last by order.
  await page.getByRole('button', {name: 'Add a course'}).last().click();
  let form = page.locator('form').last();
  await form.getByRole('textbox').nth(0).fill(COURSE.name);
  await form.getByRole('textbox').nth(1).fill(COURSE.code);
  await form.getByRole('button', {name: 'Add a course'}).click();
  await expect(page.getByText(COURSE.code, {exact: true})).toBeVisible();

  const courseRow = page
    .locator('div')
    .filter({has: page.getByText(COURSE.code, {exact: true})})
    .last();
  await courseRow.getByRole('button', {name: 'Add a subject'}).click();
  form = page.locator('form').last();
  await form.getByRole('textbox').nth(0).fill(SUBJECT);
  await form.getByRole('button', {name: 'Add a subject'}).click();
  await expect(page.getByText(SUBJECT, {exact: true})).toBeVisible();

  expect(await db().subject.count({where: {name: SUBJECT, course: {code: COURSE.code}}})).toBe(1);
});

test('a second subject in a course does not leak into the first one', async ({page}) => {
  // The probe subject goes under **Science**, beside Information Technology:
  // same course, different subject. That is the case the scoping has to
  // survive, and the one a course-only filter would get wrong.
  const science = await db().stream.findUniqueOrThrow({where: {code: 'SCI'}});
  const version = await db().syllabusVersion.findFirstOrThrow({
    where: {standardId: science.standardId, status: 'ACTIVE'},
  });

  // Clear any probe a previous run left behind before making this one.
  //
  // The cleanup below is in a `finally`, which covers a failing test and not
  // an interrupted one — and a run stopped half way then left a subject whose
  // name is unique per course, so every later run failed on the constraint
  // rather than on anything it was testing. Starting from a known state is
  // the test's own job.
  await db().chapter.deleteMany({where: {subject: {courseId: science.id, code: 'PROBE'}}});
  await db().subject.deleteMany({where: {courseId: science.id, code: 'PROBE'}});

  const intruder = await db().subject.create({
    data: {courseId: science.id, name: 'Probe second subject', code: 'PROBE', order: 99},
  });
  const chapter = await db().chapter.create({
    data: {
      versionId: version.id,
      streamId: science.id,
      subjectId: intruder.id,
      number: 90,
      code: 'SCI-90',
      name: CHAPTER.name,
    },
  });

  try {
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);

    // The question bank is Information Technology's, and the context bar
    // says so: School › Class › Course › Subject (M10A §2.1).
    const whereAmI = page.getByRole('navigation', {name: 'Where you are'});

    await page.goto('/f/questions?stream=SCI');
    await expect(page.getByRole('heading', {name: 'Question bank'})).toBeVisible();
    await expect(whereAmI).toContainText('Information Technology');
    await expect(whereAmI).toContainText('Science');
    await expect(page.getByText(CHAPTER.name)).toHaveCount(0);

    // So is the syllabus content tree.
    await page.goto('/f/content?stream=SCI');
    await expect(whereAmI).toContainText('Information Technology');
    await expect(page.getByText(CHAPTER.name)).toHaveCount(0);

    // And the roadmap board, which is new in H6.
    await page.goto('/f/roadmaps?course=' + science.id);
    await expect(whereAmI).toContainText('Information Technology');
    await expect(page.getByText(CHAPTER.name)).toHaveCount(0);

    // And so is what a student of that course is given to practise. A
    // signed-in user is sent home from /login, so the teacher leaves first.
    await signOut(page);
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s/practice');
    await expect(page.getByText(CHAPTER.name)).toHaveCount(0);
  } finally {
    await db().chapter.delete({where: {id: chapter.id}});
    await db().subject.delete({where: {id: intruder.id}});
  }
});

test('a student’s earlier work survived the move to subjects', async ({page}) => {
  // The migration backfilled `Chapter.subjectId` and every content query now
  // filters on it. If one chapter had been missed, a student's attempts,
  // bookmarks and mistakes would quietly stop resolving — the page would
  // render, simply empty. So this builds a small history of its own against
  // seeded questions and insists it is still reachable afterwards.
  const prisma = db();
  const student = await prisma.user.findUniqueOrThrow({
    where: {loginId: DEMO.science.loginId},
    select: {id: true},
  });
  const science = await prisma.stream.findUniqueOrThrow({where: {code: 'SCI'}});

  const questions = await prisma.question.findMany({
    where: {
      status: 'PUBLISHED',
      concept: {topic: {chapter: {streamId: science.id}}},
    },
    take: 2,
    select: {id: true, marks: true},
  });
  expect(questions.length, 'the seed has Science questions to answer').toBe(2);

  const paper = await prisma.paper.create({
    data: {
      title: 'Probe history paper',
      // A timed paper: practice is a session now and leaves no attempt (v2 §4).
      kind: 'FULL_MOCK',
      streamId: science.id,
      totalMarks: questions.reduce((sum, question) => sum + question.marks, 0),
      status: 'PUBLISHED',
      forUserId: student.id,
      items: {
        create: questions.map((question, index) => ({
          section: 'Q1',
          position: index,
          questionId: question.id,
        })),
      },
    },
  });

  const attempt = await prisma.attempt.create({
    data: {
      userId: student.id,
      paperId: paper.id,
      status: 'SUBMITTED',
      submittedAt: new Date(),
      submitReason: 'USER',
      shuffleSeed: 7,
      scoreAuto: 1,
      scoreTotal: 1,
      responses: {
        create: [
          // One right, one wrong — so it lands in results and in mistakes.
          {questionId: questions[0]!.id, isCorrect: true, marksAwarded: 1, visited: true},
          {questionId: questions[1]!.id, isCorrect: false, marksAwarded: 0, visited: true},
        ],
      },
    },
  });

  await prisma.bookmark.create({
    data: {userId: student.id, questionId: questions[0]!.id},
  });

  try {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);

    // The result of that attempt still opens.
    await page.goto(`/s/result/${attempt.id}`);
    await expect(page.getByText('Probe history paper')).toBeVisible();

    // Progress still counts it: it is the newest point on the score trend.
    await page.goto('/s/progress');
    await expect(page.getByRole('heading', {name: 'My progress'})).toBeVisible();
    await expect(page.getByRole('button', {name: /^Probe history paper, /})).toBeVisible();

    // The bookmark and the mistake are both still reachable.
    await page.goto('/s/bookmarks');
    await expect(page.getByRole('heading', {name: /Bookmarks/})).toBeVisible();
    const emptied = await page.getByText('Nothing here yet').count();
    expect(emptied, 'bookmarks and mistakes both resolved through the backfill').toBe(0);
  } finally {
    await prisma.bookmark.deleteMany({where: {userId: student.id, questionId: questions[0]!.id}});
    await prisma.attempt.delete({where: {id: attempt.id}});
    await prisma.paperItem.deleteMany({where: {paperId: paper.id}});
    await prisma.paper.delete({where: {id: paper.id}});
  }
});
