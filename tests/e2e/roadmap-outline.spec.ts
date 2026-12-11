import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {type Page, expect, test} from '@playwright/test';
import {missingReferences, readZipBundle} from '../../lib/roadmaps/bundle';
import {type OutlineItem, readOutline, waitForPoster} from '../../lib/roadmaps/outline';

/**
 * The concept list, read out of the real posters (M10A §4).
 *
 * This is a browser test because the thing being tested only exists in a
 * browser: the levels come from how each card is drawn, and the nesting comes
 * from the order the canvas emits them in. Neither can be checked against the
 * file on disk.
 *
 * What it pins is the part that would otherwise fail **quietly**. If a future
 * export changes its emission order, the counts would still match the
 * poster's own header and the list would still look plausible — while
 * `datetime-local` had silently moved from "Picker input types" to "Form".
 * So known parent→child pairs are named here, by hand, from the posters.
 */

test.describe.configure({mode: 'serial'});

interface Expectation {
  file: string;
  /** What the poster prints about itself. */
  declared: [branches: number, topics: number, subNodes: number];
  /** Parent label → the children it must have, in order. */
  pairs: [string, string[]][];
}

const POSTERS: Expectation[] = [
  {
    file: 'XII-Sci-Ch1.html',
    declared: [9, 37, 96],
    pairs: [
      ['Web designing', ['HTML5', 'Browsers']],
      ['Picker input types', ['color', 'date', 'month', 'week', 'time', 'datetime-local']],
      ['Field states', ['disabled', 'readonly', 'required']],
      ['Std XI controls', ['text / textarea', 'radio', 'checkbox', 'select', 'submit / reset']],
    ],
  },
  {
    file: 'XII-Sci-Ch2.html',
    declared: [6, 21, 29],
    pairs: [['Off-page SEO', ['Link building', 'Link popularity', 'Link exchange']]],
  },
  {
    file: 'XII-Sci-Ch3.html',
    declared: [5, 29, 56],
    pairs: [['Features', ['Light weight', 'Interpreted', 'Event-based']]],
  },
  {
    file: 'XII-Sci-Ch4.html',
    declared: [4, 21, 27],
    pairs: [['Components', ['Physical devices', 'Sensors', 'Actuators', 'Connectivity']]],
  },
  {
    file: 'XII-Sci-Ch5.html',
    declared: [9, 32, 26],
    pairs: [['Scope', ['local', 'global', 'static']]],
  },
  {
    file: 'XII-Sci-Ch6.html',
    declared: [8, 35, 28],
    pairs: [['Advantages', ['Global scope', 'Cost saving', 'Any time shopping']]],
  },
];

function flatten(items: readonly OutlineItem[], into: OutlineItem[] = []): OutlineItem[] {
  for (const item of items) {
    into.push(item);
    flatten(item.children, into);
  }
  return into;
}

async function outlineOf(page: Page, file: string) {
  await page.goto(pathToFileURL(`fixtures/roadmaps/html/${file}`).href, {
    waitUntil: 'networkidle',
  });
  await waitForPoster(page);
  return readOutline(page);
}

for (const poster of POSTERS) {
  test(`${poster.file} reads as the poster says it should`, async ({page}) => {
    test.slow();
    const result = await outlineOf(page, poster.file);
    const [branches, topics, subNodes] = poster.declared;

    // The poster's own header is the only outside check there is.
    expect(result.diagnostics.declared, 'the poster states its counts').toEqual({
      branches,
      topics,
      subNodes,
    });

    const flat = flatten(result.outline);
    const byLevel = (level: number) => flat.filter((item) => item.level === level).length;
    expect([byLevel(0), byLevel(1), byLevel(2)]).toEqual([branches, topics, subNodes]);

    // Nothing printed may be left in no level except the poster's furniture —
    // its title, the chapter name, the marks pill, the instruction line.
    //
    // The test is that each of those is a **one-off**. A card type that
    // matters is drawn many times, so a signature appearing twice or more in
    // this list means a whole kind of card stopped being recognised, which is
    // the failure worth shouting about. Naming the sizes instead would just
    // pin today's typography.
    for (const row of result.diagnostics.unlevelled) {
      expect(
        row.count,
        `a repeated card type was left in no level: ${row.signature} — ${row.samples.join(' | ')}`,
      ).toBe(1);
    }
    expect(
      result.diagnostics.unlevelled.length,
      'only furniture is unlevelled',
    ).toBeLessThanOrEqual(5);

    // And the parenting, which is the part that would fail quietly.
    for (const [parentLabel, childLabels] of poster.pairs) {
      const parent = flat.find((item) => item.label === parentLabel);
      expect(parent, `${poster.file} has a card called “${parentLabel}”`).toBeDefined();
      const children = parent!.children.map((child) => child.label);
      expect(children.slice(0, childLabels.length), `children of “${parentLabel}”`).toEqual(
        childLabels,
      );
    }
  });
}

test('the complete-syllabus map nests the same way', async ({page}) => {
  test.slow();
  const result = await outlineOf(page, 'XII-Sci-Complete-Syllabus.html');
  const flat = flatten(result.outline);

  // No header on this poster, so the shape is the check.
  expect(flat.filter((item) => item.level === 0).length).toBe(7);
  expect(flat.filter((item) => item.level === 1).length).toBe(44);
  expect(flat.filter((item) => item.level === 2).length).toBe(140);
  expect(flat.filter((item) => item.level === 3).length).toBe(401);

  const picker = flat.find((item) => item.label === 'Picker input types');
  expect(picker?.children.map((child) => child.label)).toEqual([
    'color',
    'date',
    'month',
    'week',
    'time',
    'datetime-local',
  ]);

  // The seventh band is the practicals, which the six-chapter blueprint does
  // not cover and which the owner wants kept (H6 files it as its own unit).
  expect(flat.some((item) => /Skill Oriented Practicals/i.test(item.label))).toBe(true);
});

test('the zipped folder reads exactly like the single file', async ({page}, testInfo) => {
  test.slow();

  // The same poster twice: packed into one file, and as an exported folder
  // whose fonts and stylesheet are fetched by relative path. If the two ever
  // read differently, it is the bundle handling that changed, not the poster.
  const zip = new Uint8Array(await readFile('fixtures/roadmaps/zips/ch1-folder.zip'));
  const result = readZipBundle(zip);
  expect(result.ok, 'the fixture zip opens').toBe(true);
  if (!result.ok) return;
  expect(missingReferences(result.bundle), 'nothing the page asks for is absent').toEqual([]);

  const root = testInfo.outputPath('bundle');
  for (const [path, bytes] of Object.entries(result.bundle.files)) {
    const target = join(root, path);
    await mkdir(dirname(target), {recursive: true});
    await writeFile(target, bytes);
  }

  const single = await outlineOf(page, 'XII-Sci-Ch1.html');
  await page.goto(pathToFileURL(join(root, result.bundle.entryFile)).href, {
    waitUntil: 'networkidle',
  });
  await waitForPoster(page);
  const unpacked = await readOutline(page);

  expect([unpacked.width, unpacked.height]).toEqual([single.width, single.height]);
  expect(flatten(unpacked.outline).map((item) => item.label)).toEqual(
    flatten(single.outline).map((item) => item.label),
  );
  expect(unpacked.searchText.map((line) => line.text)).toEqual(
    single.searchText.map((line) => line.text),
  );
  expect(unpacked.diagnostics.declared).toEqual({branches: 9, topics: 37, subNodes: 96});
});
