import {expect, test} from '@playwright/test';
import {DEMO, db, signIn} from './helpers/auth';
import {aScienceFullMock} from './helpers/papers';

/**
 * The desktop-only guard (spec §10.1, design/ExamDesktopOnly.dc.html).
 *
 * This one spec deliberately runs in BOTH Playwright projects. On the phone
 * project it proves the guard appears; on the desktop one it proves the guard
 * does not — a guard that fired for everybody would pass a phone-only test
 * perfectly and lock the whole college out of their mocks.
 *
 * On a phone, Tests says "Opens on a desktop" instead of Start (UI review,
 * 19 Dec 2026), so the phone half opens a paper built for it here — the
 * student who started on a desktop and followed the link on their phone.
 */

test('an exam opens on a desktop and is refused on a phone', async ({page}, testInfo) => {
  test.slow(); // generating a full mock out of the live bank

  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/tests');

  if (testInfo.project.name === 'mobile-chrome') {
    // Told before tapping anything.
    await expect(page.getByText('Opens on a desktop').first()).toBeVisible();
    await expect(page.getByRole('button', {name: 'Start', exact: true})).toHaveCount(0);

    const user = await db().user.findUniqueOrThrow({
      where: {loginId: DEMO.science.loginId},
      select: {id: true},
    });
    const source = await aScienceFullMock();
    const paper = await db().paper.create({
      data: {
        title: 'E2E phone guard mock',
        kind: 'FULL_MOCK',
        streamId: source.streamId,
        durationMin: 150,
        totalMarks: 80,
        status: 'PUBLISHED',
        forUserId: user.id,
        settings: {examScreen: true, instantFeedback: false},
        itemList: source.items.map((item) => ({
          s: item.section,
          p: item.position,
          q: item.questionId,
          ...(item.orGroup ? {o: item.orGroup} : {}),
        })),
      },
      select: {id: true},
    });
    const attempt = await db().attempt.create({
      data: {userId: user.id, paperId: paper.id, shuffleSeed: 4242},
      select: {id: true},
    });

    try {
      await page.goto(`/s/exam/${attempt.id}`);
      await expect(page.getByRole('heading', {name: 'Open this exam on a desktop'})).toBeVisible();
      await expect(page.getByRole('link', {name: 'Keep revising on my phone'})).toBeVisible();
      // The paper itself never renders, so none of it is in the page.
      await expect(page.getByRole('button', {name: 'Submit paper'})).toHaveCount(0);
      await expect(page.getByRole('timer')).toHaveCount(0);
    } finally {
      await db().attempt.delete({where: {id: attempt.id}});
      await db().paper.delete({where: {id: paper.id}});
    }
    return;
  }

  await page.getByRole('button', {name: /^(Start|Resume)$/}).first().click(); // an open mock is resumed (D-144)
  await page.waitForURL(/\/s\/exam\/[a-z0-9]+$/, {timeout: 60_000});

  await expect(page.getByRole('heading', {name: 'Open this exam on a desktop'})).toHaveCount(0);
  // A new paper shows its instructions; a resumed one that was already
  // begun opens straight on the paper (D-144). Either way it opened.
  await expect(
    page.getByRole('button', {name: /^(Start the paper|Submit paper)$/}).first(),
  ).toBeVisible();
});
