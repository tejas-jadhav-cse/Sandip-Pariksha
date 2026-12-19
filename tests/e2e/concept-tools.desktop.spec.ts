import {expect, test} from '@playwright/test';
import {DEMO, db, signIn} from './helpers/auth';

/**
 * Renaming and merging a concept from the Question bank's tag picker (D-123).
 *
 * Concepts come from the roadmaps and there is no syllabus screen, so this is
 * where a teacher tidies them. Made on a probe topic of Commerce chapter 1 and
 * removed afterwards.
 */

test.describe.configure({mode: 'serial'});

const TOPIC = '1.98';

async function cleanUp(): Promise<void> {
  await db().question.deleteMany({where: {concept: {topic: {number: TOPIC}}}});
  await db().concept.deleteMany({where: {topic: {number: TOPIC}}});
  await db().topic.deleteMany({where: {number: TOPIC}});
}

test.afterAll(cleanUp);

test('a teacher renames a concept, then merges it into another', async ({page}) => {
  await cleanUp();
  const chapter = await db().chapter.findFirstOrThrow({
    where: {stream: {code: 'COM'}, number: 1, version: {status: 'ACTIVE'}},
    select: {id: true, versionId: true},
  });
  const faculty = await db().user.findFirstOrThrow({where: {loginId: DEMO.faculty.loginId}});
  const topic = await db().topic.create({
    data: {versionId: chapter.versionId, chapterId: chapter.id, number: TOPIC, name: 'Probe'},
  });
  const [alpha, beta] = await Promise.all(
    ['alpha', 'beta'].map((name, index) =>
      db().concept.create({
        data: {
          versionId: chapter.versionId,
          topicId: topic.id,
          number: `${TOPIC}.${index + 1}`,
          code: `COM-${TOPIC}.${index + 1}`,
          name: `Probe concept ${name}`,
        },
      }),
    ),
  );
  for (const concept of [alpha!, beta!]) {
    await db().question.create({
      data: {
        conceptId: concept.id,
        type: 'TF',
        body: `Probe statement for ${concept.name}`,
        answerKey: true,
        marks: 1,
        createdById: faculty.id,
      },
    });
  }

  await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
  await page.goto(`/f/questions?course=COM&concept=${alpha!.id}`);
  await page
    .getByRole('row')
    .filter({hasText: 'Probe statement for Probe concept alpha'})
    .getByRole('button', {name: /Probe statement for Probe concept alpha/})
    .click();

  // Rename.
  await page.getByRole('button', {name: 'Rename concept'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', {name: 'Concept name'}).fill('Probe concept renamed');
  await dialog.getByRole('button', {name: 'Rename', exact: true}).click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(async () => (await db().concept.findUnique({where: {id: alpha!.id}}))?.name)
    .toBe('Probe concept renamed');

  // Merge into beta: the question moves, alpha goes.
  await page.getByRole('button', {name: 'Merge into…'}).click();
  await dialog.getByRole('combobox', {name: 'Merge into'}).click();
  await page.getByRole('option', {name: /Probe concept beta/}).click();
  await dialog.getByRole('button', {name: 'Merge', exact: true}).click();
  await expect(dialog).toHaveCount(0);

  await expect.poll(async () => db().concept.count({where: {id: alpha!.id}})).toBe(0);
  expect(await db().question.count({where: {conceptId: beta!.id}})).toBe(2);
  const entry = await db().auditLog.findFirst({
    where: {action: 'concept.merged', entityId: beta!.id},
  });
  expect(entry).not.toBeNull();
});
