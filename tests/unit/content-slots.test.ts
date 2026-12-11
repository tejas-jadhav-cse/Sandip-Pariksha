import {ContentSlot} from '@prisma/client';
import {zipSync} from 'fflate';
import {unzipSync} from 'fflate';
import {describe, expect, it} from 'vitest';
import {
  CHAPTER_SLOTS,
  CONCEPT_SLOTS,
  fileNameForSlot,
  isIgnorableZipEntry,
  mimeForFile,
  ownerOfSlot,
  parseContentFileName,
} from '../../lib/content/slots';
import {pdfTextJobId} from '../../lib/content/queue';

/**
 * Content slots and the bulk-upload file names (spec §13.4).
 *
 * The naming rule is the whole interface for the ZIP upload: a teacher names
 * sixty files in a folder and expects them to land. These tests are mostly
 * about the ways a name can be slightly wrong, because every one of those is
 * a file that silently does not arrive.
 */

describe('slots', () => {
  it('covers every slot in the schema exactly once', () => {
    const covered = [...CHAPTER_SLOTS, ...CONCEPT_SLOTS].sort();
    expect(covered).toEqual(Object.values(ContentSlot).sort());
  });

  it('knows which level each slot belongs to', () => {
    expect(ownerOfSlot(ContentSlot.CHAPTER_NOTES)).toBe('chapter');
    expect(ownerOfSlot(ContentSlot.CONCEPT_EXPLANATION)).toBe('concept');
  });
});

describe('building a name', () => {
  it('writes the names the spec gives as examples', () => {
    expect(fileNameForSlot('SCI-3', ContentSlot.CHAPTER_MINDMAP, '.pdf')).toBe(
      'SCI-3_chapter-mindmap.pdf',
    );
    expect(fileNameForSlot('SCI-3', ContentSlot.CHAPTER_NOTES, 'pdf')).toBe(
      'SCI-3_chapter-notes.pdf',
    );
    expect(fileNameForSlot('SCI-3.2.1', ContentSlot.CONCEPT_EXPLANATION, '.pdf')).toBe(
      'SCI-3.2.1_explanation.pdf',
    );
    expect(fileNameForSlot('SCI-3.2.1', ContentSlot.CONCEPT_EXTRA, '.pdf')).toBe(
      'SCI-3.2.1_extra.pdf',
    );
  });

  it('round-trips every slot through its own name', () => {
    for (const slot of Object.values(ContentSlot)) {
      const code = ownerOfSlot(slot) === 'chapter' ? 'SCI-3' : 'SCI-3.2.1';
      const parsed = parseContentFileName(fileNameForSlot(code, slot, '.pdf'));
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.value.slot).toBe(slot);
        expect(parsed.value.code).toBe(code);
      }
    }
  });
});

describe('reading a name', () => {
  it('splits on the last underscore, so an extra one is harmless', () => {
    const parsed = parseContentFileName('SCI-3_v2_chapter-notes.pdf');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.code).toBe('SCI-3_v2');
      expect(parsed.value.slot).toBe(ContentSlot.CHAPTER_NOTES);
    }
  });

  it('accepts the spellings a teacher is likely to use', () => {
    for (const name of [
      'SCI-3.2.1_explanation.pdf',
      'SCI-3.2.1_explain.png',
      'SCI-3.2.1_EXPLANATION.jpg',
    ]) {
      const parsed = parseContentFileName(name);
      expect(parsed.ok, name).toBe(true);
      if (parsed.ok) expect(parsed.value.slot).toBe(ContentSlot.CONCEPT_EXPLANATION);
    }
  });

  it('no longer knows what a concept mind map is', () => {
    // Removed by owner decision (D-106). A file named for it is not quietly
    // filed somewhere else — it comes back unparsed, so a teacher uploading
    // an old folder is told rather than finding it under "explanation".
    for (const name of ['SCI-3.2.1_mindmap.pdf', 'SCI-3.2.1_mind-map.pdf', 'SCI-3.2.1_map.png']) {
      expect(parseContentFileName(name).ok, name).toBe(false);
    }

    // The chapter mind map is a different slot and is untouched.
    expect(parseContentFileName('SCI-3_chapter-mindmap.pdf').ok).toBe(true);
  });

  it('strips a folder, so a zipped folder works the same as loose files', () => {
    const parsed = parseContentFileName('XII Science/chapter 3/SCI-3_chapter-notes.pdf');
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.code).toBe('SCI-3');
  });

  it('refuses a file type that is not a PDF or an image', () => {
    const parsed = parseContentFileName('SCI-3_chapter-notes.docx');
    expect(parsed).toEqual({ok: false, problem: 'not-accepted-type'});
  });

  it('refuses a name with no underscore at all', () => {
    expect(parseContentFileName('chapter3notes.pdf')).toEqual({ok: false, problem: 'no-separator'});
  });

  it('refuses a suffix that is not a slot', () => {
    expect(parseContentFileName('SCI-3_summary.pdf')).toEqual({ok: false, problem: 'unknown-slot'});
  });

  /**
   * The interesting one: a chapter slot named against a concept code would
   * otherwise file a chapter's notes under a concept, where nobody looks.
   */
  it('refuses a chapter slot on a concept code, and the other way round', () => {
    expect(parseContentFileName('SCI-3.2.1_chapter-notes.pdf')).toEqual({
      ok: false,
      problem: 'slot-wrong-level',
    });
    expect(parseContentFileName('SCI-3_explanation.pdf')).toEqual({
      ok: false,
      problem: 'slot-wrong-level',
    });
  });

  it('knows the three mime types and no others', () => {
    expect(mimeForFile('a.pdf')).toBe('application/pdf');
    expect(mimeForFile('a.PNG')).toBe('image/png');
    expect(mimeForFile('a.jpeg')).toBe('image/jpeg');
    expect(mimeForFile('a.svg')).toBeNull();
  });
});

describe('zip housekeeping', () => {
  it('skips what macOS and Windows add to an archive', () => {
    expect(isIgnorableZipEntry('__MACOSX/SCI-3_chapter-notes.pdf')).toBe(true);
    expect(isIgnorableZipEntry('.DS_Store')).toBe(true);
    expect(isIgnorableZipEntry('folder/Thumbs.db')).toBe(true);
    expect(isIgnorableZipEntry('chapter 3/')).toBe(true);
    expect(isIgnorableZipEntry('SCI-3_chapter-notes.pdf')).toBe(false);
  });

  it('reads back a zip of the kind faculty will build', () => {
    const archive = zipSync({
      'SCI-3_chapter-notes.pdf': new TextEncoder().encode('%PDF-1.4 notes'),
      'SCI-3.2.1_explanation.pdf': new TextEncoder().encode('%PDF-1.4 explanation'),
      '__MACOSX/._SCI-3_chapter-notes.pdf': new TextEncoder().encode('junk'),
    });

    const entries = Object.keys(unzipSync(archive)).filter((path) => !isIgnorableZipEntry(path));
    expect(entries.sort()).toEqual(['SCI-3.2.1_explanation.pdf', 'SCI-3_chapter-notes.pdf']);
  });
});

describe('pdfTextJobId', () => {
  it('carries no colon, which BullMQ refuses in a custom job id', () => {
    const id = pdfTextJobId('cmxfkmmqq0001zkgwtsy744ga');

    expect(id).not.toContain(':');
    expect(id).toContain('cmxfkmmqq0001zkgwtsy744ga');
  });

  it('gives one id per content item', () => {
    expect(pdfTextJobId('a')).not.toBe(pdfTextJobId('b'));
  });
});
