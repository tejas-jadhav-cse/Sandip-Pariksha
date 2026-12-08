/**
 * Reads the text out of a generated PDF, so a spec can assert on what will
 * actually be printed rather than on the fact that bytes arrived.
 *
 * This is the only way to prove the thing that matters about a login slip: the
 * password on it is the password that signs the student in. It is never stored
 * in the clear, so the PDF is the only copy.
 *
 * pdf.js prints a warning about standard font data it cannot fetch. Text
 * extraction does not need the glyphs, only the encoding, so the warning is
 * noise rather than a failure.
 */
export async function pdfTextItems(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const document = await pdfjs.getDocument({
    data: bytes,
    useSystemFonts: false,
    disableFontFace: true,
  }).promise;

  const items: string[] = [];
  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number);
    const content = await page.getTextContent();
    for (const item of content.items) {
      if ('str' in item && item.str.trim() !== '') items.push(item.str.trim());
    }
  }

  return items;
}

/**
 * Finds the password printed beside a PRN on a login slip.
 *
 * A slip draws the PRN, then the word "Password", then the password itself, so
 * the first value after that label belongs to this student.
 */
export function passwordForPrn(items: string[], prn: string): string | null {
  const start = items.indexOf(prn);
  if (start === -1) return null;

  const label = items.indexOf('Password', start);
  if (label === -1) return null;

  return items[label + 1] ?? null;
}
