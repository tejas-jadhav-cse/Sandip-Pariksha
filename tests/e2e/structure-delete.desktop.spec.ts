import {expect, test, type Page} from '@playwright/test';
import type {CurrentUser} from '../../lib/auth/current-user';
import {deleteStructureItem} from '../../lib/structure/delete';
import {addChapter, addClass, addCourse, addSubject} from '../../lib/structure/service';
import {listKeys, putObject} from '../../lib/s3';
import {questionImageKey} from '../../lib/questions/service';
import {DEMO, db, signIn} from './helpers/auth';

/**
 * Real delete at every level of the structure (D-124).
 *
 * Everything here is made by the test, under a class number and course codes
 * nothing else uses, and removed afterwards: the point is to watch rows and
 * files actually go, which is not something to do to the seeded tree.
 */

test.describe.configure({mode: 'serial'});

const CLASS_NUMBER = 19;
const CODE = 'PROBEDEL';
const OTHER_SCHOOL = 'PROBESCHOOL';

let faculty: CurrentUser;
let otherFaculty: CurrentUser;
let schoolId = '';

function actor(id: string): CurrentUser {
  return {id, role: 'FACULTY'} as CurrentUser;
}

async function cleanUp(): Promise<void> {
  const courses = await db().stream.findMany({
    where: {code: {startsWith: CODE}},
    select: {id: true},
  });
  const courseIds = courses.map((course) => course.id);
  const papers = await db().paper.findMany({
    where: {streamId: {in: courseIds}},
    select: {id: true},
  });
  await db().attempt.deleteMany({where: {paperId: {in: papers.map((paper) => paper.id)}}});
  await db().paper.deleteMany({where: {id: {in: papers.map((paper) => paper.id)}}});
  await db().studentProfile.deleteMany({where: {prn: {startsWith: 'PROBEDEL'}}});
  await db().user.deleteMany({where: {loginId: {startsWith: 'PROBEDEL'}}});
  const subjects = await db().subject.findMany({
    where: {courseId: {in: courseIds}},
    select: {id: true},
  });
  await db().roadmapAsset.deleteMany({
    where: {subjectId: {in: subjects.map((subject) => subject.id)}},
  });
  await db().chapter.deleteMany({where: {streamId: {in: courseIds}}});
  await db().stream.deleteMany({where: {id: {in: courseIds}}});
  const classes = await db().standard.findMany({
    where: {number: {in: [CLASS_NUMBER, CLASS_NUMBER + 1]}},
    select: {id: true},
  });
  await db().syllabusVersion.deleteMany({
    where: {standardId: {in: classes.map((klass) => klass.id)}},
  });
  await db().standard.deleteMany({where: {id: {in: classes.map((klass) => klass.id)}}});
  await db().school.deleteMany({where: {code: OTHER_SCHOOL}});
}

/** A class of ours, with a course, a subject and a chapter, all made by `by`. */
async function makeTree(by: CurrentUser, number = CLASS_NUMBER, school = schoolId) {
  const klass = await addClass(by, {schoolId: school, name: `${number}th`, number});
  if (!klass.ok) throw new Error(klass.message);
  // A chapter joins the class's active syllabus version, so it needs one.
  await db().syllabusVersion.create({
    data: {standardId: klass.id!, label: '2026-27', status: 'ACTIVE'},
  });
  const course = await addCourse(by, {classId: klass.id!, name: 'Probe', code: `${CODE}${number}`});
  if (!course.ok) throw new Error(course.message);
  const subject = await addSubject(by, {courseId: course.id!, name: 'Probe subject'});
  if (!subject.ok) throw new Error(subject.message);
  const chapter = await addChapter(by, {subjectId: subject.id!, number: 1, name: 'Probe chapter'});
  if (!chapter.ok) throw new Error(chapter.message);
  return {classId: klass.id!, courseId: course.id!, subjectId: subject.id!, chapterId: chapter.id!};
}

/** A concept with one question carrying an image, and a roadmap with stored files. */
async function fill(chapterId: string, subjectId: string, by: CurrentUser) {
  const chapter = await db().chapter.findUniqueOrThrow({where: {id: chapterId}});
  const topic = await db().topic.create({
    data: {versionId: chapter.versionId, chapterId, number: '1.1', name: 'Probe topic'},
  });
  const concept = await db().concept.create({
    data: {
      versionId: chapter.versionId,
      topicId: topic.id,
      number: '1.1.1',
      code: `${chapter.code}.1.1`,
      name: 'Probe concept',
    },
  });
  const question = await db().question.create({
    data: {
      conceptId: concept.id,
      type: 'TF',
      body: 'Probe ![](diagram.png)',
      answerKey: true,
      marks: 1,
      createdById: by.id,
    },
  });
  const imageKey = questionImageKey(question.id, 'diagram.png');
  await putObject(imageKey, new Uint8Array([1, 2, 3]), 'image/png');

  const asset = await db().roadmapAsset.create({
    data: {
      subjectId,
      chapterId,
      status: 'LIVE',
      storagePrefix: '',
      entryFile: 'index.html',
      uploadedById: by.id,
    },
  });
  await putObject(
    `roadmaps/${asset.id}/1/index.html`,
    new TextEncoder().encode('<p>x</p>'),
    'text/html',
  );
  await putObject(`roadmaps/${asset.id}/1/_lms/thumb.webp`, new Uint8Array([1]), 'image/webp');

  return {conceptId: concept.id, questionId: question.id, imageKey, assetId: asset.id};
}

async function openDelete(page: Page, name: string): Promise<void> {
  await page.goto('/f/structure');
  // Delete sits behind the row's MoreMenu, labelled with the row's own name
  // ("More actions for Probe chapter"), with Rename and the rest.
  // A click before hydration opens nothing, so open until the item shows.
  const remove = page.getByRole('menuitem', {name: 'Delete', exact: true});
  await expect(async () => {
    await page.getByRole('button', {name: `More actions for ${name}`, exact: true}).click();
    await expect(remove).toBeVisible({timeout: 2_000});
  }).toPass({timeout: 30_000});
  await remove.click();
  await expect(page.getByTestId('structure-delete-dialog')).toBeVisible();
}

test.beforeAll(async () => {
  await cleanUp();
  const user = await db().user.findUniqueOrThrow({where: {loginId: DEMO.faculty.loginId}});
  faculty = actor(user.id);
  const other = await db().user.upsert({
    where: {loginId: 'PROBEDEL-FAC'},
    create: {loginId: 'PROBEDEL-FAC', role: 'FACULTY', passwordHash: 'x'},
    update: {},
  });
  otherFaculty = actor(other.id);
  schoolId = (await db().school.findFirstOrThrow({orderBy: [{order: 'asc'}, {name: 'asc'}]})).id;
});

test.beforeEach(cleanUp);
test.afterAll(cleanUp);

test('a chapter deletes with its roadmap, concepts, questions and their files', async ({page}) => {
  const tree = await makeTree(faculty);
  const filled = await fill(tree.chapterId, tree.subjectId, faculty);

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await openDelete(page, 'Probe chapter');

  const dialog = page.getByTestId('structure-delete-dialog');
  await expect(dialog.getByRole('heading', {name: 'Delete Probe chapter?'})).toBeVisible();
  await expect(dialog.getByTestId('delete-impact')).toContainText('1 question');
  await expect(dialog.getByTestId('delete-impact')).toContainText('1 roadmap');
  await expect(dialog).toContainText('This can’t be undone.');

  // Type-to-confirm: Delete stays asleep until the exact name is typed.
  const remove = dialog.getByRole('button', {name: 'Delete', exact: true});
  await expect(remove).toBeDisabled();
  await dialog.getByRole('textbox').fill('Probe chap');
  await expect(remove).toBeDisabled();
  await dialog.getByRole('textbox').fill('Probe chapter');
  await expect(remove).toBeEnabled();
  await remove.click();
  await expect(dialog).toHaveCount(0);

  expect(await db().chapter.count({where: {id: tree.chapterId}})).toBe(0);
  expect(await db().concept.count({where: {id: filled.conceptId}})).toBe(0);
  expect(await db().question.count({where: {id: filled.questionId}})).toBe(0);
  expect(await db().roadmapAsset.count({where: {id: filled.assetId}})).toBe(0);
  expect(await listKeys(`roadmaps/${filled.assetId}/`)).toEqual([]);
  expect(await listKeys(filled.imageKey)).toEqual([]);

  const entry = await db().auditLog.findFirst({
    where: {action: 'structure.deleted', entityId: tree.chapterId},
  });
  expect(entry?.before).toMatchObject({level: 'chapter', name: 'Probe chapter'});
  expect((entry?.before as {counts: {questions: number}}).counts.questions).toBe(1);

  // The last chapter at its level goes as easily as any other: the subject
  // is still there, now empty.
  expect(await db().subject.count({where: {id: tree.subjectId}})).toBe(1);
});

test('a subject, a course and a class each delete with everything under them', async () => {
  // Subject.
  let tree = await makeTree(faculty);
  let filled = await fill(tree.chapterId, tree.subjectId, faculty);
  const subject = await deleteStructureItem(faculty, 'subject', tree.subjectId, 'Probe subject');
  expect(subject.ok).toBe(true);
  expect(await db().subject.count({where: {id: tree.subjectId}})).toBe(0);
  expect(await db().chapter.count({where: {id: tree.chapterId}})).toBe(0);
  expect(await db().question.count({where: {id: filled.questionId}})).toBe(0);
  expect(await listKeys(`roadmaps/${filled.assetId}/`)).toEqual([]);

  // Course: its subjects and chapters, and the course's own papers.
  const course = await deleteStructureItem(
    faculty,
    'course',
    tree.courseId,
    `${CLASS_NUMBER}th Probe`,
  );
  expect(course.ok).toBe(true);
  expect(await db().stream.count({where: {id: tree.courseId}})).toBe(0);

  // Class: a fresh tree, deleted from the top.
  await cleanUp();
  tree = await makeTree(faculty);
  filled = await fill(tree.chapterId, tree.subjectId, faculty);
  const klass = await deleteStructureItem(faculty, 'class', tree.classId, `${CLASS_NUMBER}th`);
  expect(klass.ok).toBe(true);
  if (klass.ok) {
    expect(klass.impact.counts).toMatchObject({courses: 1, subjects: 1, chapters: 1, questions: 1});
  }
  expect(await db().standard.count({where: {id: tree.classId}})).toBe(0);
  expect(await db().stream.count({where: {id: tree.courseId}})).toBe(0);
  expect(await db().question.count({where: {id: filled.questionId}})).toBe(0);
  expect(await listKeys(filled.imageKey)).toEqual([]);
});

test('a course with students, or a chapter with results, is blocked', async ({page}) => {
  const tree = await makeTree(faculty);
  const filled = await fill(tree.chapterId, tree.subjectId, faculty);

  // A student enrolled in the course.
  const year = await db().academicYear.findFirstOrThrow();
  await db().user.create({
    data: {
      loginId: 'PROBEDEL-STU',
      role: 'STUDENT',
      passwordHash: 'x',
      student: {
        create: {
          prn: 'PROBEDEL-STU',
          fullName: 'Probe Student',
          streamId: tree.courseId,
          division: 'A',
          academicYearId: year.id,
        },
      },
    },
  });

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await openDelete(page, 'Probe');
  const dialog = page.getByTestId('structure-delete-dialog');
  await expect(dialog.getByTestId('delete-blockers')).toContainText(
    `Move or remove the 1 student in ${CLASS_NUMBER}th Probe first.`,
  );
  await expect(dialog.getByRole('link', {name: 'Open Students'})).toHaveAttribute(
    'href',
    `/f/students?course=${tree.courseId}`,
  );
  await expect(dialog.getByRole('textbox')).toBeDisabled();
  await expect(dialog.getByRole('button', {name: 'Delete', exact: true})).toBeDisabled();
  await dialog.getByRole('button', {name: 'Cancel'}).click();

  // And the server says the same, whatever a page claims.
  const refused = await deleteStructureItem(
    faculty,
    'course',
    tree.courseId,
    `${CLASS_NUMBER}th Probe`,
  );
  expect(refused).toMatchObject({ok: false, reason: 'blocked'});

  // A submitted paper over the chapter's question blocks the chapter.
  const paper = await db().paper.create({
    data: {
      title: 'Probe paper',
      kind: 'MODEL',
      streamId: tree.courseId,
      totalMarks: 1,
      items: {create: {section: 'Q2', position: 1, questionId: filled.questionId}},
    },
  });
  const student = await db().user.findUniqueOrThrow({where: {loginId: 'PROBEDEL-STU'}});
  await db().attempt.create({
    data: {userId: student.id, paperId: paper.id, status: 'SUBMITTED', shuffleSeed: 1},
  });

  await openDelete(page, 'Probe chapter');
  await expect(page.getByTestId('delete-blockers')).toContainText(
    'This chapter has 1 submitted paper and 0 live exams; results can’t be deleted from here.',
  );
  const blocked = await deleteStructureItem(faculty, 'chapter', tree.chapterId, 'Probe chapter');
  expect(blocked).toMatchObject({ok: false, reason: 'blocked'});
  expect(await db().question.count({where: {id: filled.questionId}})).toBe(1);
});

test('another teacher’s item can be deleted; one in another school cannot', async ({page}) => {
  // Made by someone else in the same school: D-130 lets any teacher there
  // delete it, so the button is offered.
  const theirs = await makeTree(otherFaculty);

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto('/f/structure');
  // The row's own menu, by its label; open until its Delete shows (a click
  // before hydration opens nothing).
  const remove = page.getByRole('menuitem', {name: 'Delete', exact: true}).filter({visible: true});
  await expect(async () => {
    await page.getByRole('button', {name: 'More actions for Probe chapter', exact: true}).click();
    await expect(remove).toHaveCount(1, {timeout: 2_000});
  }).toPass({timeout: 30_000});
  await page.keyboard.press('Escape');
  const allowed = await deleteStructureItem(faculty, 'chapter', theirs.chapterId, 'Probe chapter');
  expect(allowed).toMatchObject({ok: true});

  // Made by this teacher, but in another school.
  const school = await db().school.create({
    data: {code: OTHER_SCHOOL, name: 'Probe school', order: 99},
  });
  const elsewhere = await makeTree(faculty, CLASS_NUMBER + 1, school.id);
  const other = await deleteStructureItem(
    faculty,
    'class',
    elsewhere.classId,
    `${CLASS_NUMBER + 1}th`,
  );
  expect(other).toMatchObject({ok: false, reason: 'forbidden'});
  expect(await db().standard.count({where: {id: elsewhere.classId}})).toBe(1);
});
