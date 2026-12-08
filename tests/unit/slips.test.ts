import {PDFDocument} from 'pdf-lib';
import {describe, expect, it} from 'vitest';
import {
  type CredentialListStudent,
  SLIPS_PER_PAGE,
  type SlipStudent,
  buildCredentialListPdf,
  buildLoginSlipsPdf,
} from '../../lib/pdf/slips';

/**
 * Printed credentials (spec §13.6).
 *
 * A slip is the only moment a password is readable, and it is printed in front
 * of a class — so the things that matter are that the file is always openable,
 * that the page count is what the teacher expects to feed the printer, and
 * that nothing in a name can make the job throw.
 */

const BRANDING = {
  collegeName: 'Sandip University JC',
  appName: 'IT Practice',
  website: 'https://itpractice.example.edu',
};

const student = (index: number): SlipStudent => ({
  prn: `2026SUJC0${1234 + index}`,
  fullName: `Student ${index + 1}`,
  className: '12 Sci A',
  password: `Kx7mP2q${index}`,
});

const listStudent = (index: number): CredentialListStudent => ({...student(index), division: 'A'});

async function pagesIn(bytes: Uint8Array): Promise<number> {
  const pdf = await PDFDocument.load(bytes);
  return pdf.getPageCount();
}

describe('login slips', () => {
  it('produces a real PDF', async () => {
    const bytes = await buildLoginSlipsPdf([student(0)], BRANDING);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    expect(await pagesIn(bytes)).toBe(1);
  });

  it('fits eight to a page and starts a ninth on page two', async () => {
    const eight = Array.from({length: SLIPS_PER_PAGE}, (_, index) => student(index));
    expect(await pagesIn(await buildLoginSlipsPdf(eight, BRANDING))).toBe(1);

    const nine = [...eight, student(8)];
    expect(await pagesIn(await buildLoginSlipsPdf(nine, BRANDING))).toBe(2);
  });

  it('gets a whole class onto the right number of pages', async () => {
    const forty = Array.from({length: 40}, (_, index) => student(index));
    expect(await pagesIn(await buildLoginSlipsPdf(forty, BRANDING))).toBe(5);
  });

  it('still opens when nobody was selected', async () => {
    expect(await pagesIn(await buildLoginSlipsPdf([], BRANDING))).toBe(1);
  });

  it('survives a name the standard fonts cannot spell', async () => {
    // The ERP could hand back a Devanagari name; a thrown encoding error would
    // take down the whole print job for the class.
    const devanagari: SlipStudent = {...student(0), fullName: 'आरव पाटील'};
    expect(await pagesIn(await buildLoginSlipsPdf([devanagari], BRANDING))).toBe(1);
  });

  it('survives a name far too long for the slip', async () => {
    const long: SlipStudent = {...student(0), fullName: 'Aaravkumar '.repeat(30)};
    expect(await pagesIn(await buildLoginSlipsPdf([long], BRANDING))).toBe(1);
  });
});

describe('credential list', () => {
  it('produces a real PDF with a row per student', async () => {
    const bytes = await buildCredentialListPdf(
      Array.from({length: 5}, (_, index) => listStudent(index)),
      BRANDING,
      'XII Science A — 2026-27',
    );
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    expect(await pagesIn(bytes)).toBe(1);
  });

  it('runs onto a second page rather than off the first', async () => {
    const many = Array.from({length: 120}, (_, index) => listStudent(index));
    expect(await pagesIn(await buildCredentialListPdf(many, BRANDING, 'Whole class'))).toBe(3);
  });

  it('still opens when nobody was selected', async () => {
    expect(await pagesIn(await buildCredentialListPdf([], BRANDING, 'Nobody'))).toBe(1);
  });
});
