import {type Page, expect, test} from '@playwright/test';
import {PubStatus, QType} from '@prisma/client';
import {DEMO, db, signIn} from './helpers/auth';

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
const BREAKABLE = {code: 'SCI-4', name: 'Emerging Technologies'};

test.describe('a quick test on a concept', () => {
  test('draws five questions, marks each one, and ends with a score', async ({page}) => {
    test.slow(); // five questions, five server round trips, one attempt written

    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto(`/s/syllabus/${CONCEPT.chapter}?concept=${CONCEPT.code}`);

    await expect(page.getByRole('heading', {name: /^Quick test · /})).toBeVisible();
    await page.getByRole('button', {name: 'Start quick test'}).click();

    // "Question 1 of 5 · Q3" — the count is what the bank could supply.
    const counter = page.getByText(/^Question \d+ of \d+ · /);
    await expect(counter).toBeVisible();
    const total = Number((await counter.innerText()).match(/of (\d+)/)![1]);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(5);

    for (let number = 1; number <= total; number += 1) {
      await expect(page.getByText(new RegExp(`^Question ${number} of ${total} · `))).toBeVisible();
      await answerWhateverIsAsked(page);

      await page.getByRole('button', {name: 'Check answer'}).click();

      // The verdict arrives from the server: nothing on this page knew it
      // before the answer was sent (spec §8.3).
      await expect(page.getByText(/^(Correct\.|Not quite\.)/)).toBeVisible();

      await page.getByRole('button', {name: number === total ? 'Finish' : 'Next question'}).click();
    }

    await expect(page.getByRole('heading', {name: 'Done'})).toBeVisible();
    await expect(page.getByText(/^\d+(\.\d+)? out of \d+/)).toBeVisible();
    await expect(page.getByText(/\d+ of \d+ right\./)).toBeVisible();
  });

  test('leaves an attempt behind, scored and submitted', async () => {
    const attempt = await db().attempt.findFirst({
      where: {userId: await scienceUserId(), paper: {kind: 'QUICK'}},
      orderBy: {startedAt: 'desc'},
      select: {
        status: true,
        scoreAuto: true,
        scoreTotal: true,
        responses: {select: {isCorrect: true}},
      },
    });

    expect(attempt?.status).toBe('SUBMITTED');
    // Q1–Q6 are marked by the machine, so a quick test has a final total at
    // once — nothing on it waits for a teacher (spec §9.3).
    expect(attempt?.scoreTotal).toBe(attempt?.scoreAuto);
    expect(attempt?.responses.every((response) => response.isCorrect !== null)).toBe(true);
  });
});

test.describe('a concept test', () => {
  test('is offered beside the quick test and draws ten questions', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto(`/s/syllabus/${CONCEPT.chapter}?concept=${CONCEPT.code}`);

    await page.getByRole('button', {name: 'Concept test · 10 Qs'}).click();

    await expect(page.getByRole('heading', {name: /^Concept test · /})).toBeVisible();
    const counter = page.getByText(/^Question \d+ of \d+ · /);
    await expect(counter).toBeVisible();

    const attempt = await db().attempt.findFirst({
      where: {userId: await scienceUserId(), paper: {kind: 'CONCEPT'}},
      orderBy: {startedAt: 'desc'},
      select: {paper: {select: {items: {select: {questionId: true}}}}},
    });
    // Ten is what it asks for; a thin concept gives what it has (D-44).
    expect(attempt?.paper.items.length).toBeGreaterThan(0);
    expect(attempt?.paper.items.length).toBeLessThanOrEqual(10);
  });

  test('the chapter page starts a chapter test', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto(`/s/syllabus/${CONCEPT.chapter}`);

    // Live since M6; it was a disabled "coming soon" until the engine existed.
    await page.getByRole('button', {name: 'Chapter test'}).click();

    await expect(page).toHaveURL(/\/s\/practice\/run\/[a-z0-9]+$/, {timeout: 30_000});
    await expect(page.getByText(/^Question 1 of \d+ · /)).toBeVisible();

    const attempt = await db().attempt.findFirst({
      where: {userId: await scienceUserId(), paper: {kind: 'CHAPTER'}},
      orderBy: {startedAt: 'desc'},
      select: {paper: {select: {durationMin: true}}},
    });
    expect(attempt?.paper.durationMin).toBeNull(); // untimed (spec §8.1)
  });

  test('the concept card no longer offers a bookmark of its own', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto(`/s/syllabus/${CONCEPT.chapter}?concept=${CONCEPT.code}`);

    await expect(page.getByRole('heading', {name: 'The audio element', exact: true})).toBeVisible();
    // A bookmark is a question (spec §7); it lives on each question instead.
    await expect(page.getByRole('button', {name: 'Bookmark', exact: true})).toHaveCount(0);
  });
});

test.describe('bookmarks', () => {
  test('a question bookmarked in practice can be practised again from /s/bookmarks', async ({
    page,
  }) => {
    const userId = await scienceUserId();
    await db().bookmark.deleteMany({where: {userId}});

    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto(`/s/syllabus/${CONCEPT.chapter}?concept=${CONCEPT.code}`);
    await page.getByRole('button', {name: 'Start quick test'}).click();
    await expect(page.getByText(/^Question 1 of \d+ · /)).toBeVisible();

    await page.getByRole('button', {name: 'Bookmark', exact: true}).click();
    await expect(page.getByRole('button', {name: 'Bookmarked'})).toBeVisible();
    expect(await db().bookmark.count({where: {userId}})).toBe(1);

    await page.goto('/s/bookmarks');
    await page.getByRole('button', {name: 'Practise the one bookmark'}).click();

    await expect(page).toHaveURL(/\/s\/practice\/run\/[a-z0-9]+$/);
    await expect(page.getByText(/^Question 1 of 1 · /)).toBeVisible();

    await db().bookmark.deleteMany({where: {userId}});
  });
});

test.describe('the custom mock builder', () => {
  test('totals chapters 1 and 3 the way the board weights them', async ({page}) => {
    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s/practice?tab=custom');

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

    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s/practice?tab=custom');

    await page.getByRole('checkbox', {name: /^1 Advanced Web Designing/}).click();
    await page.getByRole('checkbox', {name: /^3 Advanced JavaScript/}).click();
    await page.getByRole('button', {name: 'Start in exam screen'}).click();

    await expect(page).toHaveURL(/\/s\/exam\/[a-z0-9]+$/);
    // The exam screen is M7's; what the builder owes is the paper behind it,
    // so this stops at the instructions page and checks the paper itself.
    await expect(page.getByRole('button', {name: 'Start the paper'})).toBeVisible();

    const attemptId = page.url().split('/').pop()!;
    const attempt = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {
        status: true,
        deadlineAt: true,
        paper: {select: {kind: true, totalMarks: true, durationMin: true, items: true}},
      },
    });

    expect(attempt?.status).toBe('IN_PROGRESS');
    // A timed paper gets its deadline from the server, not from the browser
    // (spec §10.2); the exam screen only ever reads it.
    expect(attempt?.deadlineAt).not.toBeNull();
    expect(attempt?.paper.kind).toBe('CUSTOM');
    expect(attempt?.paper.totalMarks).toBe(35);
    expect(attempt?.paper.durationMin).toBe(70);
    expect(attempt?.paper.items).toHaveLength(20);

    // No question twice in one paper (spec §8.1).
    const ids = attempt!.paper.items.map((item) => item.questionId);
    expect(new Set(ids).size).toBe(ids.length);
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
      await page.goto('/s/practice?tab=custom');

      await page.getByRole('checkbox', {name: new RegExp(`^4 ${BREAKABLE.name}`)}).click();
      await page.getByRole('button', {name: 'Start in exam screen'}).click();

      // Not a smaller paper, and not a bare "something went wrong": the cell
      // a teacher has to fill (spec §8.1).
      await expect(
        page.getByText(`This paper cannot be built yet: ${BREAKABLE.code} Q1 still need more`),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/s\/practice/);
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
 * A quick test only ever draws the objective types (spec §8.1), so this is a
 * text box, two radios, a list of radios or a list of checkboxes — and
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

  const choices = main.getByRole('radiogroup', {name: 'Your answer'}).getByRole('radio');
  await expect(choices.first()).toBeVisible();
  await choices.first().click();
}
