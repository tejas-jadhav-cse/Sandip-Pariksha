import {expect, test} from '@playwright/test';
import {DEMO, db, signIn} from './helpers/auth';
import {itemsOf} from './helpers/papers';

/**
 * v2 §4 moved practice answers into the browser. Timed papers must not
 * follow: the exam screen of a mock (and so of a paper, a series paper or a
 * live exam, which render through the same view) carries no answer key, no
 * accepted spelling and no explanation until the paper is submitted.
 */
test('a full mock in progress sends no answers to the browser', async ({page}) => {
  test.slow();
  await signIn(page, DEMO.science.loginId, DEMO.science.password);
  await page.goto('/s/tests');
  await page.getByRole('button', {name: 'Start', exact: true}).click();
  await page.waitForURL(/\/s\/exam\/[a-z0-9]+$/, {timeout: 60_000});
  const attemptId = page.url().split('/').pop()!;

  const attempt = await db().attempt.findUniqueOrThrow({
    where: {id: attemptId},
    select: {paperId: true},
  });
  const items = await itemsOf(attempt.paperId);
  const questions = await db().question.findMany({
    where: {id: {in: items.map((item) => item.questionId)}},
    select: {
      type: true,
      answerKey: true,
      acceptedAnswers: true,
      explanation: true,
      modelAnswer: true,
    },
  });

  // The questions reach the page only once the clock has started, so start it
  // — the page under test is the paper itself, not its instructions.
  const origin = new URL(page.url()).origin;
  const begun = await page.request.post(`/api/attempts/${attemptId}/begin`, {
    headers: {origin},
  });
  expect(begun.ok()).toBe(true);

  const html = await (await page.request.get(`/s/exam/${attemptId}`)).text();
  expect(html).not.toMatch(/answerKey|acceptedAnswers|modelAnswer|markingPoints/);

  // The secrets themselves, wherever they are distinctive enough to search for.
  const secrets = questions.flatMap((question) => [
    ...(question.type === 'FIB' ? question.acceptedAnswers : []),
    question.explanation ?? '',
    question.modelAnswer ?? '',
  ]);
  for (const secret of secrets.filter((text) => text.length >= 12)) {
    expect(html, secret).not.toContain(secret);
  }

  // Handed in, so no other spec's Start resumes a paper with its clock running.
  await page.request.post(`/api/attempts/${attemptId}/submit`, {
    headers: {origin, 'content-type': 'application/json'},
    data: {},
  });
});
