import {PDFDocument, StandardFonts} from 'pdf-lib';

/**
 * A PDF carrying the lines it is given, one line per line, wrapping onto a new
 * page when the current one runs out.
 *
 * Shared by the content e2e spec (which needs a real file to upload) and the
 * text-extraction unit test (which needs to know what should come back out).
 *
 * Keep the lines short. A single very long drawn string does not survive the
 * round trip: pdf.js hands back only the first ~90 characters of it, so a test
 * that wants a lot of text wants a lot of lines.
 */
export async function samplePdf(lines: string[]): Promise<Buffer> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);

  const top = 780;
  const step = 24;
  const bottom = 48;

  let page = document.addPage([595, 842]);
  let y = top;

  for (const line of lines) {
    if (y < bottom) {
      page = document.addPage([595, 842]);
      y = top;
    }
    page.drawText(line, {x: 56, y, size: 12, font});
    y -= step;
  }

  return Buffer.from(await document.save());
}
