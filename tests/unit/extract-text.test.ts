import {PDFDocument} from 'pdf-lib';
import {describe, expect, it} from 'vitest';
import {MAX_EXTRACTED_CHARS, extractPdfText} from '@/lib/content/extract-text';
import {samplePdf} from '../helpers/sample-pdf';

/**
 * The worker job behind `ContentItem.extractedText` (spec §13.4).
 *
 * What matters here is not that pdf.js works — it is that a scanned page is
 * told apart from a typed one. A teacher who uploads a photographed chapter
 * gets "no text found" on the slot instead of silently losing it from search.
 */

describe('extractPdfText', () => {
  it('reads the words out of a typed PDF', async () => {
    const bytes = await samplePdf([
      'Advanced JavaScript',
      'The onclick event runs a function when the user clicks an element.',
    ]);

    const result = await extractPdfText(bytes);

    expect(result.pages).toBe(1);
    expect(result.looksScanned).toBe(false);
    expect(result.text).toContain('Advanced JavaScript');
    expect(result.text).toContain('onclick event');
  });

  it('keeps every page, in order', async () => {
    const document = await PDFDocument.create();
    const first = await PDFDocument.load(await samplePdf(['Page one text']));
    const second = await PDFDocument.load(await samplePdf(['Page two text']));
    for (const source of [first, second]) {
      const [page] = await document.copyPages(source, [0]);
      document.addPage(page);
    }

    const result = await extractPdfText(await document.save());

    expect(result.pages).toBe(2);
    expect(result.text.split('\n')).toEqual(['Page one text', 'Page two text']);
  });

  it('calls a PDF with no selectable text a scan', async () => {
    // A page with nothing drawn on it is the closest thing to a photographed
    // page that can be built without shipping an image fixture: pdf.js finds
    // no text items either way.
    const document = await PDFDocument.create();
    document.addPage([595, 842]);

    const result = await extractPdfText(await document.save());

    expect(result.looksScanned).toBe(true);
    expect(result.text).toBe('');
  });

  it('stops a runaway file from filling the column', async () => {
    const line = 'Quick notes line that repeats and repeats and repeats and repeats again.';
    const lines = Array.from({length: 3_500}, () => line);
    expect(lines.join(' ').length).toBeGreaterThan(MAX_EXTRACTED_CHARS);

    const result = await extractPdfText(await samplePdf(lines));

    // Trimming can shave a space off the cut, so this is "at the cap", not
    // "exactly the cap".
    expect(result.text.length).toBeLessThanOrEqual(MAX_EXTRACTED_CHARS);
    expect(result.text.length).toBeGreaterThan(MAX_EXTRACTED_CHARS - 5);
  }, 60_000);
});
