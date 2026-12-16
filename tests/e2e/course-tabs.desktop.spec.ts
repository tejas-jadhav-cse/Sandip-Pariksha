import {expect, test, type Page} from '@playwright/test';
import {DEMO, db, signIn} from './helpers/auth';

/**
 * The shared course tabs never flash an old course (D-122).
 *
 * The bug: a click highlighted the new tab, the screen re-rendered with the
 * old course while the server was still answering, and then the new one
 * landed — new → old → new. The fix keeps the URL as the only source of
 * truth and the clicked tab highlighted until the last navigation lands.
 *
 * The check records every change of `aria-selected` with a MutationObserver
 * while four clicks go in as fast as a person can make them, then asserts
 * the recorded sequence only ever moves forward through the clicks.
 */

const CLICKS = ['11th General', '12th Commerce', '12th Science', '11th General'];

async function recordSelection(page: Page): Promise<void> {
  await page.evaluate(`(() => {
    window.__tabSeq = [];
    const read = () => {
      const tab = document.querySelector('[data-testid="course-tabs"] [role="tab"][aria-selected="true"]');
      // The tab carries a hidden copy of its label (a width sizer).
      const copy = tab ? tab.cloneNode(true) : null;
      if (copy) copy.querySelectorAll('[aria-hidden="true"]').forEach((node) => node.remove());
      const label = copy ? copy.textContent.trim() : '';
      if (label !== window.__tabSeq[window.__tabSeq.length - 1]) window.__tabSeq.push(label);
    };
    read();
    new MutationObserver(read).observe(document.body, {subtree: true, childList: true, attributes: true});
  })()`);
}

/** Each recorded state must be the start or a later click than the one before it. */
function movesOnlyForward(sequence: string[], start: string): boolean {
  const steps = [start, ...CLICKS];
  let at = 0;
  for (const label of sequence.slice(1)) {
    const next = steps.findIndex((step, index) => index > at && step === label);
    if (next === -1) return false;
    at = next;
  }
  return true;
}

for (const screen of [
  {path: '/f/questions', name: 'Question bank'},
  {path: '/f/roadmaps', name: 'Roadmaps'},
  {path: '/f/students', name: 'Students'},
]) {
  test(`${screen.name}: fast course switching never shows an older tab`, async ({page}) => {
    await signIn(page, DEMO.faculty.loginId, DEMO.faculty.password);
    await page.goto(screen.path);
    const tabs = page.getByTestId('course-tabs');
    await expect(tabs).toBeVisible();

    await recordSelection(page);
    const start = ((await page.evaluate('window.__tabSeq')) as string[])[0];

    for (const label of CLICKS) {
      await tabs.getByRole('tab', {name: label, exact: true}).click();
    }

    const general = await db().stream.findUniqueOrThrow({where: {code: 'XI_COMMON'}});
    await expect(page).toHaveURL(new RegExp(`course=${general.id}`));
    await expect(page.getByTestId('course-content')).not.toHaveAttribute('aria-busy', 'true');

    const sequence = (await page.evaluate('window.__tabSeq')) as string[];
    test.info().annotations.push({type: 'aria-selected', description: sequence.join(' → ')});
    expect(sequence.at(-1)).toBe('11th General');
    expect(movesOnlyForward(sequence, start ?? ''), sequence.join(' → ')).toBe(true);

    // And the content is the final tab's, not a leftover of an earlier one.
    if (screen.path === '/f/students') {
      const rows = page.getByRole('row').filter({has: page.getByRole('link')});
      const expected = await db().studentProfile.count({
        where: {stream: {code: 'XI_COMMON'}, user: {deletedAt: null}},
      });
      await expect(rows).toHaveCount(expected);
    } else {
      await expect(page.getByRole('navigation', {name: 'Where you are'})).toContainText('General');
    }
  });
}
