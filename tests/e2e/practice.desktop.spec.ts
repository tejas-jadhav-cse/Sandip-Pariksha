import {type Page, expect, test} from '@playwright/test';
import {PubStatus, QType} from '@prisma/client';
import {DEMO, db, signIn} from './helpers/auth';
import {itemsOf} from './helpers/papers';

/**
 * Practice and the paper engine, end to end (spec §8, §12.2).
 *
 * Three things are worth proving through a browser rather than in a unit test:
 * that a quick test really draws, marks and finishes against the live bank;
 * that the custom-mock builder's arithmetic is the arithmetic the generator
 * then uses; and that a bank with a hole in it refuses the paper and says
 * which hole, instead of quietly handing out a smaller one.
 */

test.describe.configure({mode: 'serial'});

/** A concept with a full sample bank behind it (spec §2.3 chapter 1). */
const CONCEPT = {chapter: 'SCI-1', code: 'SCI-1.1.1'};

/**
 * Chapter 4 is this file's to break.
 *
 * The thin-bank test has to take questions away from the shared dev database,
 * so it takes them from the one chapter no other spec reads: the question-bank
 * and syllabus specs both work on chapter 1.
 */
/** Addresses of the removed saved-questions and wrong-answers lists (D-118). */
const OLD_LIST_URLS = ['/s/bookmarks', '/s/practice/session?mode=old'];

const BREAKABLE = {code: 'SCI-4', name: 'Emerging Technologies'};

test.describe('a practice session (v2 §4)', () => {
  test('checks every answer in the browser and saves one summary at the end', async ({page}) => {
    test.slow();
    const userId = await scienceUserId();
    const before = await db().practiceSession.count({where: {userId}});

    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto(`/s/syllabus/${CONCEPT.chapter}?concept=${CONCEPT.code}`);
    await page.getByRole('link', {name: 'Practise this concept'}).click();
    await expect(page).toHaveURL(/\/s\/practice\/session\?concept=/);

    const counter = page.getByText(/^Question \d+ of \d+ · /);
    await expect(counter).toBeVisible();
    const total = Number((await counter.innerText()).match(/of (\d+)/)![1]);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(30);

    // From here until the end, answering asks the server nothing.
    const posts: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET') posts.push(request.url());
    });

    const answered = Math.min(total, 3);
    for (let number = 1; number <= answered; number += 1) {
      await expect(page.getByText(new RegExp(`^Question ${number} of ${total} · `))).toBeVisible();
      await answerWhateverIsAsked(page);
      await page.getByRole('button', {name: 'Check answer'}).click();
      await expect(page.getByText(/^(Correct\.|Not quite\.)/)).toBeVisible();
      if (number < answered) await page.getByRole('button', {name: 'Next question'}).click();
    }
    expect(posts).toEqual([]);

    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/practice/sessions') && response.request().method() === 'POST',
    );
    await page.getByRole('button', {name: 'End practice'}).click();
    // Ending with questions left asks first.
    if (total > answered) {
      await page.getByRole('alertdialog').getByRole('button', {name: 'End practice'}).click();
    }
    expect((await saved).ok()).toBe(true);
    expect(posts).toHaveLength(1);

    await expect(page.getByRole('heading', {name: 'Practice finished'})).toBeVisible();
    await expect(page.getByText(`${answered} answered`)).toBeVisible();

    const session = await db().practiceSession.findFirst({
      where: {userId},
      orderBy: {endedAt: 'desc'},
    });
    expect(await db().practiceSession.count({where: {userId}})).toBe(before + 1);
    expect(session?.kind).toBe('CONCEPT');
    expect(session?.attempted).toBeGreaterThanOrEqual(answered);
    expect(session!.correct).toBeLessThanOrEqual(session!.attempted);
    // No attempt, no per-answer rows: practice left only its summary.
    expect(
      await db().attempt.count({
        where: {userId, paper: {kind: {in: ['QUICK', 'CONCEPT', 'CHAPTER', 'PRACTICE']}}},
      }),
    ).toBe(0);
  });

  test('a session left by closing the page is still saved, by beacon', async ({browser}) => {
    const userId = await scienceUserId();
    const before = await db().practiceSession.count({where: {userId}});

    const context = await browser.newContext();
    const page = await context.newPage();
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto(`/s/practice/session?chapter=${CONCEPT.chapter}`);
    await expect(page.getByText(/^Question 1 of \d+ · /)).toBeVisible();
    await answerWhateverIsAsked(page);
    await page.getByRole('button', {name: 'Check answer'}).click();
    await expect(page.getByText(/^(Correct\.|Not quite\.)/)).toBeVisible();

    await page.close({runBeforeUnload: true});
    await expect
      .poll(() => db().practiceSession.count({where: {userId}}), {timeout: 15_000})
      .toBe(before + 1);
    await context.close();
  });

  test('the chapter page starts a chapter session', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto(`/s/syllabus/${CONCEPT.chapter}`);
    await page.getByRole('link', {name: 'Practise this chapter'}).click();
    await expect(page).toHaveURL(/\/s\/practice\/session\?chapter=SCI-1$/, {timeout: 30_000});
    await expect(page.getByText(/^Question 1 of \d+ · /)).toBeVisible();
  });

  test('never sends a RESERVED question to the browser', async ({page}) => {
    const reserved = await db().question.findFirst({
      where: {status: PubStatus.PUBLISHED, type: QType.FIB, concept: {code: CONCEPT.code}},
      select: {id: true, body: true},
    });
    expect(reserved).not.toBeNull();
    await db().question.update({where: {id: reserved!.id}, data: {status: PubStatus.RESERVED}});
    try {
      await signIn(page, DEMO.science.loginId, DEMO.science.password);
      const html = await (
        await page.request.get(`/s/practice/session?concept=${CONCEPT.code}`)
      ).text();
      expect(html).not.toContain(reserved!.id);
    } finally {
      await db().question.update({where: {id: reserved!.id}, data: {status: PubStatus.PUBLISHED}});
    }
  });

  test('offers no way to save a question for later (D-118)', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto(`/s/practice/session?concept=${CONCEPT.code}`);
    await expect(page.getByText(/^Question 1 of \d+ · /)).toBeVisible();
    // End practice, Skip and Check answer are the buttons a question has.
    const buttons = await page.getByRole('main').getByRole('button').allInnerTexts();
    expect(buttons.filter((label) => /save|later/i.test(label))).toEqual([]);
  });

  test('an old list link lands on My progress (D-118)', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    for (const path of OLD_LIST_URLS) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/s\/progress$/);
    }
  });
});

test.describe('the custom mock builder', () => {
  test('totals chapters 1 and 3 the way the board weights them', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s/tests/build');

    await expect(page.getByRole('heading', {name: 'Choose chapters'})).toBeVisible();

    await page.getByRole('checkbox', {name: /^1 Advanced Web Designing/}).click();
    await page.getByRole('checkbox', {name: /^3 Advanced JavaScript/}).click();

    // Spec §2.3: chapter 1 carries 20 marks and chapter 3 carries 15, and
    // 150 × 35 / 80 rounds up to 70 minutes (spec §8.1). The three tiles are
    // the only headings on the page that are bare numbers.
    await expect(page.getByRole('heading', {name: '35', exact: true})).toBeVisible();
    await expect(page.getByRole('heading', {name: '70', exact: true})).toBeVisible();
    await expect(page.getByRole('heading', {name: '20', exact: true})).toBeVisible();

    // And the per-section mix those 35 marks break into.
    await expect(page.getByRole('cell', {name: 'Q4 MCQ, two correct'})).toBeVisible();
  });

  test('starts the paper in the exam screen and records the attempt', async ({page}) => {
    test.slow(); // twenty questions drawn out of the live bank

    // A custom mock left open by an earlier, failed run is resumed by the
    // builder (D-144), past its instructions. Expired, it is closed instead.
    await db().attempt.updateMany({
      where: {userId: await scienceUserId(), status: 'IN_PROGRESS', paper: {kind: 'CUSTOM'}},
      data: {deadlineAt: new Date(Date.now() - 120_000)},
    });

    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s/tests/build');

    await page.getByRole('checkbox', {name: /^1 Advanced Web Designing/}).click();
    await page.getByRole('checkbox', {name: /^3 Advanced JavaScript/}).click();
    await page.getByRole('button', {name: 'Start in exam screen'}).click();

    await expect(page).toHaveURL(/\/s\/exam\/[a-z0-9]+$/);
    // The exam screen is M7's; what the builder owes is the paper behind it,
    // so this stops at the instructions page and checks the paper itself.
    await expect(page.getByRole('button', {name: 'START EXAM'})).toBeVisible();

    const attemptId = page.url().split('/').pop()!;
    const attempt = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {
        status: true,
        deadlineAt: true,
        paperId: true,
        paper: {select: {kind: true, totalMarks: true, durationMin: true}},
      },
    });

    expect(attempt?.status).toBe('IN_PROGRESS');
    // The clock starts at Start, not when the paper was built (UI review,
    // 19 Dec 2026): on the instructions page there is no deadline yet.
    expect(attempt?.deadlineAt).toBeNull();
    expect(attempt?.paper.kind).toBe('CUSTOM');
    expect(attempt?.paper.totalMarks).toBe(35);
    expect(attempt?.paper.durationMin).toBe(70);
    const items = await itemsOf(attempt!.paperId);
    expect(items).toHaveLength(20);

    // No question twice in one paper (spec §8.1).
    const ids = items.map((item) => item.questionId);
    expect(new Set(ids).size).toBe(ids.length);

    // Start gets its deadline from the server, not from the browser (spec
    // §10.2); the exam screen only ever reads it.
    await page.getByRole('checkbox', {name: 'I have read the instructions'}).click();
    await page.getByRole('button', {name: 'START EXAM'}).click();
    await expect(page.getByRole('heading', {name: /^Question /})).toBeVisible();
    await expect
      .poll(async () => {
        const row = await db().attempt.findUnique({
          where: {id: attemptId},
          select: {deadlineAt: true},
        });
        return row?.deadlineAt ?? null;
      })
      .not.toBeNull();

    // Handed in, so the next run's Start draws a paper rather than resuming
    // this one with its clock running.
    await page.evaluate(async (id) => {
      await fetch(`/api/attempts/${id}/submit`, {
        method: 'POST',
        headers: {'content-type': 'application/json'},
        body: '{}',
      });
    }, attemptId);
  });
});

test.describe('a bank with a hole in it', () => {
  test('refuses the paper and names the cell that is short', async ({page}) => {
    const hidden = await db().question.findMany({
      where: {
        status: PubStatus.PUBLISHED,
        type: QType.FIB,
        concept: {topic: {chapter: {code: BREAKABLE.code}}},
      },
      select: {id: true},
    });
    expect(hidden.length).toBeGreaterThan(0);

    await db().question.updateMany({
      where: {id: {in: hidden.map((question) => question.id)}},
      data: {status: PubStatus.ARCHIVED},
    });

    try {
      await signIn(page, DEMO.science.loginId, DEMO.science.password);
      await page.goto('/s/tests/build');

      await page.getByRole('checkbox', {name: new RegExp(`^4 ${BREAKABLE.name}`)}).click();
      await page.getByRole('button', {name: 'Start in exam screen'}).click();

      // Not a smaller paper, and not a bare "something went wrong": the cell
      // a teacher has to fill (spec §8.1).
      // Named by chapter and section, not by code (UI review, 19 Dec 2026).
      await expect(
        // The chapter's full name, which may carry a bracketed subtitle.
        page.getByText(
          new RegExp(
            `the question bank is short for 4 ${BREAKABLE.name}.*\\(Q1 Fill in the blanks\\)`,
          ),
        ),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/s\/tests\/build/);
    } finally {
      await db().question.updateMany({
        where: {id: {in: hidden.map((question) => question.id)}},
        data: {status: PubStatus.PUBLISHED},
      });
    }
  });
});

async function scienceUserId(): Promise<string> {
  const user = await db().user.findUnique({
    where: {loginId: DEMO.science.loginId},
    select: {id: true},
  });
  return user!.id;
}

/**
 * Answers whichever control the question put on the screen.
 *
 * Practice only ever draws the objective types (spec §8.1), so this is a
 * text box, two radios, a list of radios, a list of checkboxes or the match
 * selects — and
 * answering all four shapes through the real controls is half the point of
 * running this in a browser at all. Whether the answer is right does not
 * matter; that the flow marks it does.
 */
async function answerWhateverIsAsked(page: Page): Promise<void> {
  // Scoped to the question, not to the page: the sidebar carries a language
  // radio group of its own, and `getByRole('radio')` finds "English" first.
  const main = page.getByRole('main');

  const textBox = main.getByRole('textbox', {name: 'Your answer'});
  if ((await textBox.count()) > 0) {
    await textBox.fill('<form>');
    return;
  }

  const checkboxes = main.getByRole('checkbox');
  if ((await checkboxes.count()) > 0) {
    await checkboxes.first().click();
    return;
  }

  // A match is checked once every item has one; an item already chosen in
  // another row is disabled, so each row takes the first one still free.
  const matches = main.getByRole('combobox');
  const rows = await matches.count();
  if (rows > 0) {
    for (let row = 0; row < rows; row += 1) {
      await matches.nth(row).click();
      await page.getByRole('option', {disabled: false}).first().click();
    }
    return;
  }

  const choices = main.getByRole('radiogroup', {name: 'Your answer'}).getByRole('radio');
  await expect(choices.first()).toBeVisible();
  await choices.first().click();
}
