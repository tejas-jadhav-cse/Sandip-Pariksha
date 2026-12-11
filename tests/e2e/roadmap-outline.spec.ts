import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {type Page, chromium, expect, test} from '@playwright/test';
import {PDFDict, PDFDocument, PDFName} from 'pdf-lib';
import {missingReferences, readZipBundle, singleFileBundle} from '../../lib/roadmaps/bundle';
import {type OutlineItem, readOutline, waitForPoster} from '../../lib/roadmaps/outline';
import {splitCards} from '../../lib/roadmaps/print';
import {renderRoadmap} from '../../lib/roadmaps/render';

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

    // The credits strip, which every printed page carries (R-1). It is a
    // thin band at the very foot of the poster — and it has to be found as
    // one, because the words also appear in the body. Chapter 1 cites
    // ebalbharati.in a sixth of the way down, and taking that as part of the
    // credits crops three quarters of the map onto every sheet.
    const credits = result.creditsBox;
    expect(credits, `${poster.file} has credits`).not.toBeNull();
    expect(credits!.h, 'the credits are a strip, not a slab').toBeLessThan(150);
    expect(
      result.height - (credits!.y + credits!.h),
      'the credits sit at the foot of the poster',
    ).toBeLessThan(150);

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

test.describe('rendering an upload', () => {
  const unpack = async (name: string, root: string) => {
    const result = readZipBundle(new Uint8Array(await readFile(`fixtures/roadmaps/zips/${name}`)));
    expect(result.ok, `${name} opens`).toBe(true);
    if (!result.ok) throw new Error('unreadable fixture');
    return {bundle: result.bundle, root};
  };

  test('produces the size, the list, a thumbnail and a print file', async ({}, testInfo) => {
    test.slow();
    const browser = await chromium.launch();
    try {
      const {bundle, root} = await unpack('ch1-folder.zip', testInfo.outputPath('good'));
      const steps: number[] = [];
      const outcome = await renderRoadmap(browser, bundle, root, {
        onProgress: (percent) => steps.push(percent),
      });

      expect(outcome.ok, outcome.ok ? '' : outcome.reason).toBe(true);
      if (!outcome.ok) return;

      expect(outcome.rendered.width).toBe(1700);
      expect(outcome.rendered.height).toBe(7900);
      expect(flatten(outcome.rendered.outline)).toHaveLength(142);
      expect(outcome.rendered.diagnostics.declared).toEqual({
        branches: 9,
        topics: 37,
        subNodes: 96,
      });

      // Real files, not empty buffers.
      expect(outcome.rendered.thumbnail.byteLength).toBeGreaterThan(2_000);
      expect(outcome.rendered.pdf?.byteLength ?? 0).toBeGreaterThan(10_000);
      expect(Buffer.from(outcome.rendered.pdf!.slice(0, 5)).toString('latin1')).toBe('%PDF-');

      // The faculty table is fed as the job goes, not at the end.
      expect(steps[0]).toBeLessThan(50);
      expect(steps.at(-1)).toBe(100);
    } finally {
      await browser.close();
    }
  });

  test('prints the whole poster onto A4 landscape, cutting no card', async ({}, testInfo) => {
    test.slow();
    const browser = await chromium.launch();
    try {
      const {bundle, root} = await unpack('ch1-folder.zip', testInfo.outputPath('print'));
      const outcome = await renderRoadmap(browser, bundle, root, {
        title: 'Chapter 1 · Advanced Web Designing',
      });
      expect(outcome.ok, outcome.ok ? '' : outcome.reason).toBe(true);
      if (!outcome.ok) return;

      const {printPdf, printPlan, boxes, creditsBox} = outcome.rendered;
      expect(Buffer.from(printPdf!.slice(0, 5)).toString('latin1')).toBe('%PDF-');

      // 7,900px of poster does not fit one sheet, and the pages between the
      // first and the last cover every row in between.
      expect(printPlan.length).toBeGreaterThan(1);
      expect(printPlan[0]!.startY).toBe(0);
      expect(printPlan.at(-1)!.endY).toBe(outcome.rendered.height);

      // At least one page stops short of a full sheet — that is the plan
      // backing off to a gap rather than cutting where the paper ran out.
      const tallest = Math.max(...printPlan.map((page) => page.endY - page.startY));
      expect(
        printPlan.slice(0, -1).some((page) => page.endY - page.startY < tallest - 1),
        'a page ends early at a gap',
      ).toBe(true);

      // The rule: no page break passes through a card. 142 real cards from
      // the real poster, not a hand-built fixture.
      expect(boxes.length).toBeGreaterThan(100);
      expect(splitCards(boxes, printPlan).map((card) => `${card.y}+${card.h}`)).toEqual([]);
      // One page of Chapter 1 *is* forced on a landscape sheet: its two
      // columns overlap continuously for longer than the sheet is tall, so
      // there is no row where nothing crosses. That is allowed — what is not
      // allowed is a card ending up in halves, and the assertion above says
      // none does, because a crossed card starts the next page whole.
      expect(printPlan.filter((page) => page.forced).length).toBeLessThanOrEqual(2);

      const pdf = await PDFDocument.load(printPdf!);
      expect(pdf.getPageCount()).toBe(printPlan.length);

      // Every page is A4 **landscape** and carries two images: its own slice
      // of the poster, and the creators' credits (R-1). Landscape because
      // portrait reduces a 1,700px poster to about 3.9pt, which is on the
      // page and not readable; the wider sheet gets it to 5.7pt (D-90).
      // The credits are embedded once, so the shared reference is the one
      // that appears on every page.
      //
      // What the crop *is* matters as much as that it is there: counting
      // images alone passed happily while the "credits" were three quarters
      // of the map, reprinted on all four sheets.
      expect(creditsBox).not.toBeNull();
      expect(creditsBox!.h).toBeLessThan(150);
      expect(outcome.rendered.height - (creditsBox!.y + creditsBox!.h)).toBeLessThan(150);
      const perPage = pdf.getPages().map((page) => {
        const size = page.getSize();
        expect(Math.round(size.width)).toBe(842);
        expect(Math.round(size.height)).toBe(595);
        const xObjects = page.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
        return (xObjects?.entries() ?? []).map(([, ref]) => String(ref));
      });

      for (const [index, refs] of perPage.entries()) {
        expect(refs, `page ${index + 1} draws its slice and the credits`).toHaveLength(2);
      }
      const onEveryPage = perPage[0]!.filter((ref) => perPage.every((page) => page.includes(ref)));
      expect(onEveryPage, 'one image is repeated on every page: the credits').toHaveLength(1);
    } finally {
      await browser.close();
    }
  });

  test('prints a poster wider than the window it was rendered in', async ({}, testInfo) => {
    test.slow();
    const browser = await chromium.launch();
    try {
      // Chapter 5 is 2,388 px wide against a 1,700 px window. Everything
      // downstream crops the screenshot, so a poster wider than the viewport
      // is the case where cropping to the *document's* width rather than the
      // image's would throw — or silently cut the right-hand column off.
      const bytes = new Uint8Array(await readFile('fixtures/roadmaps/html/XII-Sci-Ch5.html'));
      const parsed = singleFileBundle('XII-Sci-Ch5.html', bytes);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;

      const outcome = await renderRoadmap(browser, parsed.bundle, testInfo.outputPath('wide'), {
        title: 'Chapter 5 · Server-Side Scripting (PHP)',
      });
      expect(outcome.ok, outcome.ok ? '' : outcome.reason).toBe(true);
      if (!outcome.ok) return;

      const {width, height, boxes, printPlan, printPdf, creditsBox} = outcome.rendered;
      expect([width, height]).toEqual([2388, 7076]);
      expect(splitCards(boxes, printPlan)).toEqual([]);
      expect(printPlan.at(-1)!.endY).toBe(height);
      expect(creditsBox!.h).toBeLessThan(150);
      expect((await PDFDocument.load(printPdf!)).getPageCount()).toBe(printPlan.length);
    } finally {
      await browser.close();
    }
  });

  test('fails readably on a font only its own script asks for', async ({}, testInfo) => {
    test.slow();
    const browser = await chromium.launch();
    try {
      const {bundle, root} = await unpack('bad-missing-font.zip', testInfo.outputPath('font'));

      // The markup never mentions it — the reference lives inside the page's
      // own script data — so this is caught only by watching the page load.
      expect(missingReferences(bundle)).toEqual([]);

      const outcome = await renderRoadmap(browser, bundle, root, {makePdf: false});
      expect(outcome.ok).toBe(false);
      if (outcome.ok) return;
      expect(outcome.reason).toContain('needs a file that is not in the upload');
      expect(outcome.reason).toContain('.woff2');
    } finally {
      await browser.close();
    }
  });

  test('fails readably on a stylesheet the markup names', async ({}, testInfo) => {
    test.slow();
    const browser = await chromium.launch();
    try {
      const {bundle, root} = await unpack('bad-missing-asset.zip', testInfo.outputPath('css'));
      const outcome = await renderRoadmap(browser, bundle, root, {makePdf: false});
      expect(outcome.ok).toBe(false);
      if (outcome.ok) return;
      expect(outcome.reason).toContain('assets/page.css');
    } finally {
      await browser.close();
    }
  });
});

test('warns, but does not refuse, when a page reaches another origin', async ({}, testInfo) => {
  test.slow();
  const browser = await chromium.launch();
  try {
    const result = readZipBundle(
      new Uint8Array(await readFile('fixtures/roadmaps/zips/warn-outside-origin.zip')),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const outcome = await renderRoadmap(browser, result.bundle, testInfo.outputPath('outside'), {
      makePdf: false,
    });

    // It renders, so it goes live — but the viewer's CSP will block that
    // stylesheet in front of students, and the teacher is told so.
    expect(outcome.ok, outcome.ok ? '' : outcome.reason).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.rendered.warnings.join(' ')).toContain('fonts.googleapis.com');
    expect(outcome.rendered.warnings.join(' ')).toContain('will not appear');
  } finally {
    await browser.close();
  }
});
