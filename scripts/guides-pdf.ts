/**
 * Printable PDFs of the guides (Phase 2 §G8, D-141):
 *
 *   pnpm guides:pdf
 *
 * Renders docs/guides/*.md with the same parser the app uses, inlines the
 * screenshots, and prints with Playwright's Chromium into public/guides/,
 * where /help links to them. The student guide must fit one A4 page; the
 * script fails if it does not. Run it after changing a guide or a screenshot.
 */
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from '@playwright/test';
import {parse, toHtml} from '../lib/guides/markdown';

const ROOT = process.cwd();

const STYLE = `
  @page { size: A4; margin: 14mm 14mm 16mm; }
  body { font-family: Figtree, "Segoe UI", "Noto Sans Devanagari", "Nirmala UI", sans-serif; color: #111; font-size: 10.5pt; line-height: 1.45; }
  h1 { font-size: 20pt; margin: 0 0 6pt; }
  h2 { font-size: 13.5pt; margin: 16pt 0 4pt; page-break-after: avoid; }
  h3 { font-size: 11.5pt; margin: 10pt 0 3pt; }
  p, li { margin: 3pt 0; }
  ul, ol { margin: 3pt 0 3pt 16pt; padding: 0; }
  code { font-family: Consolas, "Courier New", monospace; font-size: 0.95em; background: #f1f1f1; padding: 0 2pt; border-radius: 2pt; }
  aside { border-left: 3pt solid #0074e2; padding: 4pt 8pt; background: #eef5ff; margin: 6pt 0; }
  figure { margin: 6pt 0 10pt; page-break-inside: avoid; }
  figure img { width: 100%; border: 0.5pt solid #ccc; border-radius: 4pt; }
  figcaption { font-size: 8.5pt; color: #555; margin-top: 2pt; }
  table { border-collapse: collapse; width: 100%; margin: 6pt 0; page-break-inside: avoid; }
  th, td { border: 0.5pt solid #ccc; padding: 3pt 5pt; text-align: left; vertical-align: top; }
  th { background: #f1f1f1; }
  a { color: #111; text-decoration: none; }
  .compact { font-size: 9.2pt; line-height: 1.32; }
  .compact h1 { font-size: 15pt; margin-bottom: 2pt; }
  .compact h2 { font-size: 11pt; margin: 7pt 0 2pt; }
  .compact p, .compact li { margin: 1.5pt 0; }
`;

async function imageData(src: string): Promise<string> {
  const at = src.indexOf('public/');
  if (at < 0) return src;
  const bytes = await readFile(join(ROOT, src.slice(at)));
  const type = src.endsWith('.png') ? 'image/png' : 'image/jpeg';
  return `data:${type};base64,${bytes.toString('base64')}`;
}

async function html(file: string, compact: boolean): Promise<string> {
  const blocks = parse(await readFile(join(ROOT, 'docs', 'guides', file), 'utf8'));
  const images = new Map<string, string>();
  for (const block of blocks) {
    if (block.kind === 'image') images.set(block.src, await imageData(block.src));
  }
  // Links to other repository files mean nothing on paper; keep their text.
  const body = toHtml(blocks, (src) => images.get(src) ?? src).replace(/<a href="[^"]*\.md[^"]*">([^<]*)<\/a>/g, '$1');
  return `<!doctype html><html><head><meta charset="utf-8"><style>${STYLE}</style></head><body class="${compact ? 'compact' : ''}">${body}</body></html>`;
}

const JOBS = [
  {source: 'faculty.md', out: 'faculty-guide.pdf', onePage: false},
  {source: 'student.en.md', out: 'student-guide-en.pdf', onePage: true},
  {source: 'student.mr.md', out: 'student-guide-mr.pdf', onePage: true},
];

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const job of JOBS) {
      await page.setContent(await html(job.source, job.onePage), {waitUntil: 'load'});
      const pdf = await page.pdf({format: 'A4', printBackground: true, preferCSSPageSize: true});
      const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length;
      if (job.onePage && pages !== 1) throw new Error(`${job.source} takes ${pages} pages; it must fit one A4 page`);
      await writeFile(join(ROOT, 'public', 'guides', job.out), pdf);
      console.log(`public/guides/${job.out}  ${pages} page${pages === 1 ? '' : 's'}  ${Math.round(pdf.length / 1024)} KB`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
