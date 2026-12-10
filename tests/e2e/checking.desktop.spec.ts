import {type Page, expect, test} from '@playwright/test';
import {DEMO, db, signIn, signOut} from './helpers/auth';
import {releaseLock, takeLock} from '../../lib/checking/locks';
import {recheck} from '../../lib/checking/service';

/**
 * Q7 and Q8 checking, end to end (spec §12.3, §9.3).
 *
 * The scenario is the one the board's own rules make awkward: a student who
 * answers six of the eight Q7 questions and both options of Q8A. Five of the
 * six count, the better of the two Q8A options counts, and the student's
 * total out of eighty must not appear until the answers that count have
 * marks — nor wait for the ones that never will.
 */

test.describe.configure({mode: 'serial'});

/** The paper this file builds and then marks. */
let attemptId = '';
let paperId = '';

async function scienceUserId(): Promise<string> {
  const user = await db().user.findUnique({
    where: {loginId: DEMO.science.loginId},
    select: {id: true},
  });
  return user!.id;
}

/**
 * Submits a full mock with six Q7 answers and both Q8A options.
 *
 * Written straight to the database rather than typed through the exam
 * screen: M7's spec already drives the screen, and what this file is about
 * starts the moment the paper is in.
 */
async function submitPaperWithManualAnswers(page: Page): Promise<void> {
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/practice?tab=mocks');
  await page.getByRole('button', {name: 'Start'}).first().click();
  await page.waitForURL(/\/s\/exam\/[a-z0-9]+$/, {timeout: 60_000});

  attemptId = page.url().split('/').pop()!;
  const attempt = await db().attempt.findUnique({
    where: {id: attemptId},
    select: {paperId: true, paper: {select: {items: true}}},
  });
  paperId = attempt!.paperId;

  const short = attempt!.paper.items
    .filter((item) => item.section === 'Q7')
    .sort((a, b) => a.position - b.position);
  const codeA = attempt!.paper.items
    .filter((item) => item.section === 'Q8A')
    .sort((a, b) => a.position - b.position);

  expect(short).toHaveLength(8);
  expect(codeA).toHaveLength(2);

  // Six of eight short answers, and both Q8A options.
  for (const [index, item] of short.slice(0, 6).entries()) {
    await db().response.upsert({
      where: {attemptId_questionId: {attemptId, questionId: item.questionId}},
      create: {
        attemptId,
        questionId: item.questionId,
        answer: `Short answer number ${index + 1}.`,
        visited: true,
      },
      update: {answer: `Short answer number ${index + 1}.`, visited: true},
    });
  }

  for (const [index, item] of codeA.entries()) {
    await db().response.upsert({
      where: {attemptId_questionId: {attemptId, questionId: item.questionId}},
      create: {
        attemptId,
        questionId: item.questionId,
        answer: `<html><!-- option ${index + 1} --></html>`,
        visited: true,
      },
      update: {answer: `<html><!-- option ${index + 1} --></html>`, visited: true},
    });
  }

  await page.evaluate(async (id) => {
    await fetch(`/api/attempts/${id}/submit`, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({}),
    });
  }, attemptId);

  await expect
    .poll(async () => {
      const row = await db().attempt.findUnique({
        where: {id: attemptId},
        select: {status: true},
      });
      return row?.status;
    })
    .toBe('SUBMITTED');
}

/**
 * Marks every answer this question still needs, and says how many it did.
 *
 * The answer header is the signal that there is something to mark: a question
 * whose answers are all checked — or that nobody answered — shows an empty
 * state with no header and no marks.
 */
async function checkWholeQuestion(page: Page, questionId: string, marks: string): Promise<number> {
  let done = 0;

  for (let guard = 0; guard < 30; guard += 1) {
    await page.goto(`/f/checking/${paperId}/${questionId}`);

    if ((await page.getByText(/^ANSWER \d+ OF \d+/).count()) === 0) break;

    const give = page.getByRole('radio', {name: `Give ${marks}`, exact: true});
    if ((await give.count()) === 0) break;
    await give.click();

    const save = page.getByRole('button', {name: /^Save /});
    await expect(save).toBeEnabled();
    await save.click();
    await page.waitForTimeout(800);
    done += 1;
  }

  return done;
}

test.describe('checking a paper with six Q7 answers and both Q8A options', () => {
  test('the student submits it and it lands in the queue', async ({page}) => {
    test.slow();
    await submitPaperWithManualAnswers(page);

    const attempt = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {manualPending: true, scoreTotal: true, scoreAuto: true},
    });
    // Twenty of the eighty marks are a person's, so there is no total yet.
    expect(attempt?.manualPending).toBe(true);
    expect(attempt?.scoreTotal).toBeNull();
    expect(attempt?.scoreAuto).not.toBeNull();

    await signOut(page);
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto('/f/checking');

    await expect(page.getByRole('heading', {name: 'Q7 and Q8 checking'})).toBeVisible();
    await expect(page.getByRole('link', {name: 'Check'}).first()).toBeVisible();
  });

  test('asks for marks on five Q7 answers, not six', async ({page}) => {
    const paper = await db().paper.findUnique({
      where: {id: paperId},
      select: {items: true},
    });
    const short = paper!.items
      .filter((item) => item.section === 'Q7')
      .sort((a, b) => a.position - b.position);

    await signOut(page);
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto(`/f/checking/${paperId}/${short[0]!.questionId}`);

    const nav = page.getByRole('navigation').last();
    // Five of the six Q7 answers want a mark — the sixth cannot count
    // however it is marked, so nobody is asked to read it — and BOTH Q8A
    // options do, because "the better of the two" is not decided until both
    // have one (spec §9.2).
    await expect(nav.getByText('1 left')).toHaveCount(7);
  });

  test('two teachers never get the same answer', async ({page}) => {
    const paper = await db().paper.findUnique({
      where: {id: paperId},
      select: {items: true},
    });
    const first = paper!.items
      .filter((item) => item.section === 'Q7')
      .sort((a, b) => a.position - b.position)[0]!;

    // The earlier test opened this row in the browser and still holds it —
    // which is the feature working. Start from nothing.
    await releaseLock(attemptId, first.questionId);

    // One teacher opens it.
    const mine = await takeLock(attemptId, first.questionId, {
      facultyId: 'faculty-one',
      name: 'Prof. One',
    });
    expect(mine.ok).toBe(true);

    try {
      // A second is refused, and told who has it.
      const theirs = await takeLock(attemptId, first.questionId, {
        facultyId: 'faculty-two',
        name: 'Prof. Two',
      });
      expect(theirs.ok).toBe(false);
      if (!theirs.ok) expect(theirs.heldBy.name).toBe('Prof. One');

      // Re-opening your own row renews it rather than locking you out.
      const again = await takeLock(attemptId, first.questionId, {
        facultyId: 'faculty-one',
        name: 'Prof. One',
      });
      expect(again.ok).toBe(true);

      // And the screen skips what somebody else holds: this question has one
      // answer, so the only one there is reads as locked.
      await signOut(page);
      await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
      await page.goto(`/f/checking/${paperId}/${first.questionId}`);
      await expect(
        page.getByRole('heading', {name: 'Every answer is open with somebody else'}),
      ).toBeVisible();
    } finally {
      await releaseLock(attemptId, first.questionId);
    }
  });

  test('marking the five that count releases the total out of 80', async ({page}) => {
    test.slow();

    const paper = await db().paper.findUnique({
      where: {id: paperId},
      select: {items: true},
    });
    const short = paper!.items
      .filter((item) => item.section === 'Q7')
      .sort((a, b) => a.position - b.position);
    const codeA = paper!.items
      .filter((item) => item.section === 'Q8A')
      .sort((a, b) => a.position - b.position);

    await signOut(page);
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);

    for (const item of short.slice(0, 6)) {
      await checkWholeQuestion(page, item.questionId, '2');
    }
    // Option 1 scores 1, option 2 scores 5: the better one must count.
    await checkWholeQuestion(page, codeA[0]!.questionId, '1');
    await checkWholeQuestion(page, codeA[1]!.questionId, '5');

    const attempt = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {manualPending: true, scoreManual: true, scoreTotal: true, scoreAuto: true},
    });

    expect(attempt?.manualPending).toBe(false);
    // Five Q7 answers at 2 = 10, plus the better Q8A option at 5.
    expect(attempt?.scoreManual).toBe(15);
    expect(attempt?.scoreTotal).toBe((attempt?.scoreAuto ?? 0) + 15);
  });

  test('the student sees the total and which answer did not count', async ({page}) => {
    await signOut(page);
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto(`/s/result/${attemptId}`);

    await expect(page.getByRole('heading', {name: 'Paper submitted'})).toBeVisible();
    // No longer "awaiting faculty check": the hero now carries a total.
    await expect(page.getByText('Awaiting faculty check')).toHaveCount(0);

    await page.goto(`/s/review/${attemptId}`);
    // The sixth Q7 answer and the weaker Q8A option are shown, and labelled.
    await expect(page.getByText('Not counted').first()).toBeVisible();
  });

  test('a re-check changes the total and tells the student', async () => {
    const paper = await db().paper.findUnique({
      where: {id: paperId},
      select: {items: true},
    });
    const first = paper!.items
      .filter((item) => item.section === 'Q7')
      .sort((a, b) => a.position - b.position)[0]!;

    const before = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {scoreTotal: true},
    });

    const faculty = await db().user.findUnique({
      where: {loginId: DEMO.faculty.loginId},
      select: {id: true, loginId: true, role: true},
    });

    const outcome = await recheck(
      {
        id: faculty!.id,
        role: faculty!.role,
        loginId: faculty!.loginId,
        status: 'ACTIVE',
        mustChangePassword: false,
        uiLanguage: 'en',
        hasTotp: false,
        name: 'Prof. Meera Deshmukh',
        student: null,
        faculty: {facultyId: faculty!.loginId, name: 'Prof. Meera Deshmukh'},
      },
      {attemptId, questionId: first.questionId, marks: 0, reason: 'Second read: off topic'},
    );

    expect(outcome.ok).toBe(true);

    const after = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {scoreTotal: true},
    });
    expect(after?.scoreTotal).toBe((before?.scoreTotal ?? 0) - 2);

    // The student is told, and the reason is on the audit record.
    const notice = await db().notification.findFirst({
      where: {userId: await scienceUserId(), kind: 'checking.recheck'},
      orderBy: {createdAt: 'desc'},
    });
    expect(notice?.text).toContain('Second read: off topic');

    const entry = await db().auditLog.findFirst({
      where: {action: 'checking.recheck', entityId: `${attemptId}:${first.questionId}`},
      orderBy: {at: 'desc'},
    });
    expect(entry).not.toBeNull();
  });
});
