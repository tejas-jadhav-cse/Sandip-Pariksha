/**
 * Reads the concept list out of every roadmap fixture and prints it.
 *
 * The list seeds the faculty syllabus (M10A §7A), so the owner checks it by
 * eye before anything is copied. This is what they read: the tree, the counts
 * against what each poster claims for itself, and what the exclusion rules
 * threw away.
 *
 *   pnpm exec tsx scripts/roadmap-outline-report.mts [file…]
 */
import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import {type OutlineItem, readOutline, waitForPoster} from '../lib/roadmaps/outline';
import {sortByCode} from '../lib/roadmaps/outline-order';

/** This script's whole purpose is its output. */
const write = (line = '') => process.stdout.write(`${line}\n`);

const DIR = 'fixtures/roadmaps/html';

function countByLevel(items: readonly OutlineItem[], into = new Map<number, number>()) {
  for (const item of items) {
    into.set(item.level, (into.get(item.level) ?? 0) + 1);
    countByLevel(item.children, into);
  }
  return into;
}

function render(items: readonly OutlineItem[], depth = 0, lines: string[] = []): string[] {
  for (const item of items) {
    lines.push(`${'  '.repeat(depth)}${item.label}`);
    render(item.children, depth + 1, lines);
  }
  return lines;
}

const files =
  process.argv.slice(2).length > 0
    ? process.argv.slice(2)
    : (await readdir(DIR)).filter((name) => name.endsWith('.html')).map((name) => join(DIR, name));

const browser = await chromium.launch();

for (const file of files) {
  const page = await browser.newPage({viewport: {width: 1700, height: 1200}});
  await page.goto(pathToFileURL(file).href, {waitUntil: 'networkidle'});
  await waitForPoster(page);

  const raw = await readOutline(page);
  // The List reads in syllabus order; the map is never reordered (D-88).
  const result = {...raw, outline: sortByCode(raw.outline)};
  const declared = result.diagnostics.declared;
  const levels = countByLevel(result.outline);
  const total = [...levels.values()].reduce((sum, n) => sum + n, 0);

  write(`\n${'='.repeat(78)}\n${file}`);
  write(`size ${result.width}x${result.height} · cards ${result.diagnostics.cards}`);
  write(`method ${result.diagnostics.method}`);
  for (const level of result.diagnostics.levels) {
    write(
      `  L${result.diagnostics.levels.indexOf(level)} ${level.signature.padEnd(12)} ${String(level.count).padStart(4)}  ${level.samples.join(' | ').slice(0, 70)}`,
    );
  }
  write(
    `found ${[...levels.entries()]
      .sort()
      .map(([l, n]) => `L${l}:${n}`)
      .join(' ')} = ${total}`,
  );
  write(
    declared
      ? `declared ${declared.branches} branches · ${declared.topics} topics · ${declared.subNodes} sub-nodes = ${declared.branches + declared.topics + declared.subNodes}`
      : 'declared (no header on this poster)',
  );
  write(`search lines ${result.searchText.length}`);

  write('\n--- list ---');
  write(render(result.outline).join('\n'));

  write('\n--- text-bearing cards in no level ---');
  if (result.diagnostics.unlevelled.length === 0) write('  (none)');
  for (const row of result.diagnostics.unlevelled) {
    write(
      `  ${String(row.count).padStart(4)}  ${row.signature.padEnd(12)} ${row.samples.join(' | ').slice(0, 90)}`,
    );
  }

  write('\n--- dropped ---');
  for (const row of result.diagnostics.dropped) {
    write(`  ${row.reason}: ${row.samples.slice(0, 8).join(' | ')}`);
  }

  await page.close();
}

await browser.close();
