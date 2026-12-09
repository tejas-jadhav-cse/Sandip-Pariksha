/**
 * Pulling the words out of an uploaded PDF (spec §13.4).
 *
 * The text lands in `ContentItem.extractedText`, where it feeds the search
 * over notes (basic in Phase 1, full-text in Phase 2) and lets the content
 * manager say whether a file has anything readable in it at all — a scanned
 * page photographed on a phone extracts to nothing, and a teacher is better
 * off knowing that in December than a student discovering it in March.
 *
 * Kept apart from the worker's job wiring so it can be unit-tested and called
 * from a script without a Redis connection.
 */

/** Stop a pathological file from filling a text column (and the backup). */
export const MAX_EXTRACTED_CHARS = 200_000;

export interface ExtractedText {
  text: string;
  pages: number;
  /** True when the PDF carried no selectable text — a scan, most likely. */
  looksScanned: boolean;
}

export async function extractPdfText(bytes: Uint8Array): Promise<ExtractedText> {
  // The legacy build is the one that runs under plain Node without a DOM.
  // pdf.js warns about standard font data it cannot fetch; extraction needs
  // the encodings, not the glyphs, so the warning is noise.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

  // pdf.js refuses a Node Buffer by name, even though a Buffer *is* a
  // Uint8Array and so passes the type check. Every caller that reaches a file
  // through `getObject` is already fine; a caller holding an upload body is
  // not, and would find out at runtime. Normalise here instead.
  const data = bytes.constructor === Uint8Array ? bytes : Uint8Array.from(bytes);

  const document = await pdfjs.getDocument({
    data,
    useSystemFonts: false,
    disableFontFace: true,
  }).promise;

  const pages: string[] = [];
  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number);
    const content = await page.getTextContent();
    const line = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    pages.push(line);
    if (pages.join('\n').length > MAX_EXTRACTED_CHARS) break;
  }
  await document.cleanup();

  const text = pages.join('\n').slice(0, MAX_EXTRACTED_CHARS).trim();
  return {text, pages: document.numPages, looksScanned: text === ''};
}
