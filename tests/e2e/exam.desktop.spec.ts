import {Prisma} from '@prisma/client';
import {type Page, expect, test} from '@playwright/test';
import {DEMO, db, signIn} from './helpers/auth';
import {itemsOf} from './helpers/papers';

/**
 * The board-style exam screen, end to end (spec §10, §11).
 *
 * The things worth driving a real browser for are the ones a unit test cannot
 * see: that an answer of every type survives a reload, that the Status panel says
 * what the student's paper actually is, that submitting produces a Q1–Q6
 * score with Q7 and Q8 still pending, and that the two ways a paper ends
 * without the student pressing anything — the clock and the warning limit —
 * really end it.
 */

test.describe.configure({mode: 'serial'});

async function scienceUserId(): Promise<string> {
  const user = await db().user.findUnique({
    where: {loginId: DEMO.science.loginId},
    select: {id: true},
  });
  return user!.id;
}

/**
 * Builds a full board-pattern mock and stops on the instructions page.
 *
 * A full mock, not a custom one: only the board's own paper has Q7's eight
 * for five and Q8's two OR options in each part (spec §2.1), and those are
 * exactly the parts of this screen with nothing else like them.
 */
async function startFullMock(page: Page): Promise<string> {
  // A begun mock left open by an earlier, failed run would be resumed past
  // its instructions. Expired, it is closed by Start instead (D-55, D-144).
  await db().attempt.updateMany({
    where: {
      userId: await scienceUserId(),
      status: 'IN_PROGRESS',
      deadlineAt: {not: null},
      paper: {kind: 'FULL_MOCK'},
    },
    data: {deadlineAt: new Date(Date.now() - 120_000)},
  });
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/tests');

  await page
    .getByRole('button', {name: /^(Start|Resume)$/})
    .first()
    .click(); // an open mock is resumed (D-144)
  await page.waitForURL(/\/s\/exam\/[a-z0-9]+$/, {timeout: 60_000});

  return page.url().split('/').pop()!;
}

async function enterPaper(page: Page): Promise<void> {
  await page.getByRole('checkbox', {name: 'I have read the instructions'}).click();
  await page.getByRole('button', {name: 'START EXAM'}).click();
  await expect(page.getByRole('heading', {name: /^Question No /})).toBeVisible();
}

/**
 * Clicks a question tab and waits for its title. The board's client shows
 * Q8A and Q8B as one Q8 tab (owner, 20 Dec 2026).
 */
async function openSection(page: Page, code: string): Promise<void> {
  await page.getByRole('tab', {name: code, exact: true}).click();
  await expect(
    page.getByRole('heading', {name: new RegExp(`^Question No ${code.slice(1)}\\. `)}),
  ).toBeVisible();
}

/** A question's square on the Status panel: "Q1 Q3, answer submitted". */
const square = (page: Page, tab: string, row: string) =>
  page
    .getByRole('group', {name: `${tab} status`})
    .getByRole('button', {name: new RegExp(`^${tab} ${row}, `)});

test.describe('a full board-pattern paper', () => {
  test('is answered, cleared, reloaded and submitted', async ({page}) => {
    test.slow(); // twenty questions, a reload and a submit

    const attemptId = await startFullMock(page);
    await enterPaper(page);

    // --- Q1, fill in the blanks -------------------------------------------
    await openSection(page, 'Q1');
    await page.getByRole('textbox', {name: 'Answer to Q1', exact: true}).fill('<form>');
    await expect(square(page, 'Q1', 'Q1')).toHaveAccessibleName('Q1 Q1, answer submitted');
    // Untouched is "not submitted", never an answer.
    await expect(square(page, 'Q1', 'Q2')).toHaveAccessibleName('Q1 Q2, answer not submitted');

    // The tab's Submit sends what is pending and moves on to the next tab.
    await page.getByRole('button', {name: 'Submit', exact: true}).click();
    // Shown, and read out: the announcer's live region holds the same words.
    await expect(page.getByText('Q1 submitted. Your answers are saved.').first()).toBeVisible();
    await expect(page.getByRole('heading', {name: /^Question No 2\. /})).toBeVisible();

    // --- Q2, true or false ------------------------------------------------
    // A stored False is an answer; an untouched one is not.
    await expect(square(page, 'Q2', 'Q1')).toHaveAccessibleName('Q2 Q1, answer not submitted');
    await page
      .getByRole('radiogroup', {name: 'Answer to Q1', exact: true})
      .getByRole('radio', {name: 'True'})
      .click();

    // --- Q3, one correct --------------------------------------------------
    await openSection(page, 'Q3');
    const q3 = page.getByRole('radiogroup', {name: 'Answer to Q1', exact: true});
    await q3.getByRole('radio').first().click();

    // --- Q4, exactly two --------------------------------------------------
    await openSection(page, 'Q4');
    const q4 = page.getByRole('group', {name: 'Answer to Q1', exact: true});
    const boxes = q4.getByRole('checkbox');
    await boxes.nth(0).click();
    await boxes.nth(1).click();
    await expect(q4.getByTestId('selection-count')).toHaveText(/^2 of 2 selected/);
    // A third is refused by the screen, not only by the marking (spec §10.1).
    await expect(boxes.nth(2)).toBeDisabled();

    // --- Q5, three: two questions of three marks ---------------------------
    await openSection(page, 'Q5');
    await expect(page.getByText('2 x 3 = 6 Marks')).toBeVisible();

    // --- Q6, match: a number per letter -----------------------------------
    await openSection(page, 'Q6');
    await expect(page.getByText('Match The Following', {exact: true})).toBeVisible();
    await page.getByRole('textbox', {name: /^A\) /}).fill('1');
    await expect(square(page, 'Q6', 'Q1')).toHaveAccessibleName('Q6 Q1, answer submitted');

    // --- Q7, eight shown and any five counted -----------------------------
    await openSection(page, 'Q7');
    await expect(page.getByText('Attempt any 5 of 8')).toBeVisible();
    await page
      .getByRole('textbox', {name: 'Answer to Q1', exact: true})
      .fill('Search Engine Optimization improves a page’s ranking.');

    // --- Q8, both parts in one tab, OR between the options -----------------
    await openSection(page, 'Q8');
    await expect(page.getByText('OR', {exact: true}).first()).toBeVisible();
    await page.getByRole('textbox', {name: 'Answer to Q1', exact: true}).fill('<html></html>');

    // --- Clear one --------------------------------------------------------
    await openSection(page, 'Q3');
    await page.getByRole('button', {name: 'Clear', exact: true}).click();
    await expect(q3.getByRole('radio').first()).not.toBeChecked();

    await openSection(page, 'Q1');
    await page.getByRole('textbox', {name: 'Answer to Q1', exact: true}).fill('');
    await expect(square(page, 'Q1', 'Q1')).toHaveAccessibleName('Q1 Q1, answer not submitted');

    // --- Reload: the answers are the server's, not the page's -------------
    //
    // Waiting for the saves to land, not for a guessed interval. Each is
    // debounced 800 ms and then has to cross the wire, and on a busy dev
    // server that round trip takes longer than any number written here —
    // which made this fail at the assertions below and read like lost
    // answers rather than a race in the test.
    //
    // The CLEARED one is waited for by name. A count of answers is satisfied
    // by the four that were typed while the clear is still in flight, and
    // then the reload brings the old value back and the test blames the app.
    const cleared = await firstQuestionOf(attemptId, 'Q1');

    await expect
      .poll(
        async () =>
          db().response.count({
            where: {attemptId, answer: {not: Prisma.DbNull}},
          }),
        {timeout: 30_000, message: 'the typed answers must reach the server before the reload'},
      )
      .toBeGreaterThanOrEqual(4);

    await expect
      .poll(
        async () => {
          const row = await db().response.findUnique({
            where: {attemptId_questionId: {attemptId, questionId: cleared}},
            select: {answer: true},
          });
          return row === null || row.answer === null;
        },
        {timeout: 30_000, message: 'the cleared answer must reach the server before the reload'},
      )
      .toBe(true);

    await page.reload();
    // A paper under way does not ask for the instructions again.
    await expect(page.getByRole('heading', {name: /^Question No /})).toBeVisible();

    await openSection(page, 'Q2');
    await expect(
      page
        .getByRole('radiogroup', {name: 'Answer to Q1', exact: true})
        .getByRole('radio', {name: 'True'}),
    ).toBeChecked();
    await openSection(page, 'Q8');
    await expect(page.getByRole('textbox', {name: 'Answer to Q1', exact: true})).toHaveValue(
      '<html></html>',
    );
    await openSection(page, 'Q1');
    await expect(page.getByRole('textbox', {name: 'Answer to Q1', exact: true})).toHaveValue('');

    // --- Finish Exam ------------------------------------------------------
    await page.getByRole('button', {name: 'Finish Exam'}).click();
    await expect(page.getByRole('heading', {name: 'Finish Exam Confirmation'})).toBeVisible();
    await expect(page.getByText(/questions have no answer in them\./)).toBeVisible();
    await page.getByRole('button', {name: 'Yes', exact: true}).click();

    await expect(page).toHaveURL(new RegExp(`/s/result/${attemptId}$`), {timeout: 60_000});
    await expect(page.getByRole('heading', {name: 'Paper submitted'})).toBeVisible();

    // Q1–Q6 are marked at once; Q8 waits for a teacher (spec §9.3).
    await expect(page.getByText('Auto-checked now · Q1–Q6')).toBeVisible();
    await expect(page.getByText('Awaiting faculty check').first()).toBeVisible();

    const attempt = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {
        status: true,
        submitReason: true,
        scoreAuto: true,
        scoreTotal: true,
        manualPending: true,
      },
    });
    expect(attempt?.status).toBe('SUBMITTED');
    expect(attempt?.submitReason).toBe('USER');
    expect(attempt?.scoreAuto).not.toBeNull();
    // Twenty of the eighty marks are a person's to give.
    expect(attempt?.manualPending).toBe(true);
    expect(attempt?.scoreTotal).toBeNull();
  });

  test('the review shows what was written and what the answer was', async ({page}) => {
    const attempt = await db().attempt.findFirst({
      where: {userId: await scienceUserId(), status: 'SUBMITTED', paper: {kind: 'FULL_MOCK'}},
      orderBy: {submittedAt: 'desc'},
      select: {id: true},
    });

    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto(`/s/review/${attempt!.id}`);

    await expect(page.getByRole('heading', {name: 'Your answers'})).toBeVisible();
    await expect(page.getByText('YOU WROTE').first()).toBeVisible();
  });
});

test.describe('a paper that ends without the student', () => {
  test('is submitted when the clock runs out', async ({page}) => {
    const attemptId = await startFullMock(page);
    // Start starts the clock (UI review, 19 Dec 2026): before it there is
    // no deadline at all.
    await enterPaper(page);

    // Six seconds left, which is the one thing a mock cannot be given through
    // the UI. The clock is the server's either way (spec §10.2).
    await db().attempt.update({
      where: {id: attemptId},
      data: {deadlineAt: new Date(Date.now() + 6_000)},
    });

    // A paper under way goes straight back to its questions.
    await page.reload();
    await expect(page.getByRole('timer')).toBeVisible();

    await expect(page).toHaveURL(new RegExp(`/s/result/${attemptId}$`), {timeout: 30_000});

    const attempt = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {status: true},
    });
    expect(attempt?.status).toBe('SUBMITTED');
  });

  test('is submitted on the next request even with no worker running', async ({page}) => {
    const attemptId = await startFullMock(page);

    // Past the deadline and past the grace, with nothing watching: no browser
    // on the paper, and the e2e run has no worker process at all. The next
    // thing that touches the attempt has to close it (D-55).
    await db().attempt.update({
      where: {id: attemptId},
      data: {deadlineAt: new Date(Date.now() - 120_000)},
    });

    const before = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {status: true},
    });
    expect(before?.status).toBe('IN_PROGRESS');

    // Opening the paper is a request like any other.
    await page.goto(`/s/exam/${attemptId}`);
    await expect(page).toHaveURL(new RegExp(`/s/result/${attemptId}$`), {timeout: 30_000});

    const after = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {status: true, submitReason: true, scoreAuto: true},
    });
    expect(after?.status).toBe('SUBMITTED');
    expect(after?.submitReason).toBe('TIMER');
    // Closed AND scored: a paper that is merely marked submitted is no better
    // than one left open.
    expect(after?.scoreAuto).not.toBeNull();
  });

  test('refuses a save that arrives after the deadline', async ({page}) => {
    const attemptId = await startFullMock(page);
    await enterPaper(page);

    const questionId = await page.evaluate(() => {
      const button = document.querySelector('[aria-label^="Q1 Q1,"]');
      return button ? 'found' : 'none';
    });
    expect(questionId).toBe('found');

    await db().attempt.update({
      where: {id: attemptId},
      data: {deadlineAt: new Date(Date.now() - 120_000)},
    });

    const response = await db().response.findFirst({
      where: {attemptId},
      select: {questionId: true},
    });

    const status = await page.evaluate(
      async ({id, qid}) => {
        const r = await fetch(`/api/attempts/${id}/save`, {
          method: 'POST',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify({answers: [{questionId: qid, answer: {kind: 'text', value: 'x'}}]}),
        });
        return r.status;
      },
      {id: attemptId, qid: response?.questionId ?? 'none'},
    );

    // The save expires the paper first, then finds it closed (D-55).
    expect(status).toBe(409);
    const after = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {status: true, submitReason: true},
    });
    expect(after?.status).toBe('SUBMITTED');
    expect(after?.submitReason).toBe('TIMER');
  });

  test('is submitted at the warning limit when integrity is on', async ({page}) => {
    const attemptId = await startFullMock(page);

    const attempt = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {paperId: true, paper: {select: {settings: true}}},
    });
    await db().paper.update({
      where: {id: attempt!.paperId},
      data: {
        settings: {
          ...(attempt!.paper.settings as object),
          integrity: true,
          warningLimit: 3,
          autoSubmitOnLimit: true,
        },
      },
    });

    await page.reload();
    await enterPaper(page);

    // Driving real full-screen exits in a headless browser is unreliable, so
    // this posts the same events the client posts. The rule under test is the
    // server's: the browser does not get to decide when it has had enough.
    for (let n = 1; n <= 3; n += 1) {
      const outcome = await page.evaluate(async (id) => {
        const response = await fetch(`/api/attempts/${id}/events`, {
          method: 'POST',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify({type: 'FULLSCREEN_EXIT'}),
        });
        return response.json();
      }, attemptId);
      expect(outcome.warnings).toBe(n);
      expect(outcome.autoSubmitted).toBe(n === 3);
    }

    const after = await db().attempt.findUnique({
      where: {id: attemptId},
      select: {status: true, submitReason: true},
    });
    expect(after?.status).toBe('SUBMITTED');
    expect(after?.submitReason).toBe('WARNING_LIMIT');
  });

  test('refuses a save once the paper is closed', async ({page}) => {
    const attempt = await db().attempt.findFirst({
      where: {userId: await scienceUserId(), status: 'SUBMITTED'},
      orderBy: {submittedAt: 'desc'},
      select: {id: true, responses: {take: 1, select: {questionId: true}}},
    });

    await signIn(page, DEMO.science.loginId, DEMO.science.password);
    await page.goto('/s/practice');

    // A buffer flushed after the deadline must not reopen a scored paper.
    const status = await page.evaluate(
      async ({id, questionId}) => {
        const response = await fetch(`/api/attempts/${id}/save`, {
          method: 'POST',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify({
            answers: [{questionId, answer: {kind: 'text', value: 'too late'}}],
          }),
        });
        return response.status;
      },
      {id: attempt!.id, questionId: attempt!.responses[0]?.questionId ?? 'none'},
    );

    expect(status).toBe(409);
  });
});

test.describe('a connection that drops mid-paper (Phase 2 G5 drills)', () => {
  test('says so, keeps the answer, and saves it when the server is back', async ({page}) => {
    test.slow();
    // The assertions read English; whatever language the account was left in
    // is put back afterwards.
    const userId = await scienceUserId();
    const {uiLanguage} = await db().user.findUniqueOrThrow({
      where: {id: userId},
      select: {uiLanguage: true},
    });
    await db().user.update({where: {id: userId}, data: {uiLanguage: 'en'}});
    test.info().annotations.push({type: 'restores', description: `uiLanguage ${uiLanguage}`});
    try {
      await connectionDrill(page);
    } finally {
      await db().user.update({where: {id: userId}, data: {uiLanguage}});
    }
  });
});

async function connectionDrill(page: Page): Promise<void> {
  {
    const attemptId = await startFullMock(page);
    await enterPaper(page);
    await openSection(page, 'Q1');

    // The server stops answering saves — an app restart, a dropped cable.
    await page.route('**/api/attempts/*/save', (route) => route.abort('connectionrefused'));
    await page.getByRole('textbox', {name: 'Answer to Q1', exact: true}).fill('<table>');
    const notice = page.getByRole('status').filter({hasText: 'Connection lost'});
    await expect(notice).toBeVisible({timeout: 15_000});

    // Back again: the next sweep (every 10 s) sends the buffer and the bar goes.
    await page.unroute('**/api/attempts/*/save');
    await expect(notice).toBeHidden({timeout: 20_000});

    // Questions are shuffled per attempt, so look for the answer, not a position.
    await expect
      .poll(async () => {
        const saved = await db().response.findMany({where: {attemptId}, select: {answer: true}});
        return saved.some((row) => JSON.stringify(row.answer).includes('<table>'));
      })
      .toBe(true);

    // Handed in: Start resumes an open mock (UI review, 19 Dec 2026), and the
    // next spec to press it should get a paper of its own, not this one.
    await page.getByRole('button', {name: 'Finish Exam'}).click();
    await page.getByRole('button', {name: 'Yes', exact: true}).click();
    await expect(page).toHaveURL(new RegExp(`/s/result/${attemptId}$`), {timeout: 60_000});
  }
}

/** The question id at position 1 of a section, as the paper was built. */
async function firstQuestionOf(attemptId: string, section: string): Promise<string> {
  const attempt = await db().attempt.findUniqueOrThrow({
    where: {id: attemptId},
    select: {paperId: true},
  });
  const item = (await itemsOf(attempt.paperId))
    .filter((entry) => entry.section === section)
    .sort((a, b) => a.position - b.position)[0];
  if (!item) throw new Error(`no ${section} item`);
  return item.questionId;
}
