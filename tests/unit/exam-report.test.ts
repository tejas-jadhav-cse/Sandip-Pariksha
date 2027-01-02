import {PDFDocument} from 'pdf-lib';
import {describe, expect, it} from 'vitest';
import {deviation, findings, gradeOf, median, reportState} from '../../lib/live/exam-report';
import {buildExamReportPdf} from '../../lib/pdf/exam-report';
import {sampleExam} from '../helpers/sample-exam';

/** The academic report of a live exam (D-173). */

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

describe('when a report exists', () => {
  it('is only after the exam, with every paper checked', () => {
    expect(reportState({ended: false, papers: 30, waiting: 0})).toBe('notEnded');
    expect(reportState({ended: true, papers: 30, waiting: 1})).toBe('checking');
    expect(reportState({ended: true, papers: 30, waiting: 0})).toBe('ready');
    expect(reportState({ended: true, papers: 0, waiting: 0})).toBe('noPapers');
  });
});

describe('the figures', () => {
  const report = sampleExam(40, {absent: 3});

  it('adds each student up the same way from every side', () => {
    for (const student of report.students) {
      expect(student.total).toBeCloseTo(student.auto + student.manual);
      expect(sum(student.sections.map((section) => section.marks))).toBeCloseTo(student.total);
      expect(sum(student.chapters.map((chapter) => chapter.marks))).toBeCloseTo(student.auto);
      expect(student.total).toBeLessThanOrEqual(80);
    }
  });

  it('counts the paper the board’s way: 80 marks, whatever it prints', () => {
    expect(report.questionCount).toBe(58);
    expect(sum(report.sections.map((section) => section.possible))).toBe(80);
    expect(sum(report.chapters.map((chapter) => chapter.possible))).toBe(60);
    expect(sum(report.difficulty.map((entry) => entry.possible))).toBe(60);
  });

  it('puts everyone in exactly one class and one band', () => {
    expect(report.summary).toMatchObject({registered: 43, appeared: 40, absent: 3});
    expect(sum(report.grades.map((grade) => grade.count))).toBe(40);
    expect(sum(report.bands.map((band) => band.count))).toBe(40);
    expect(report.summary.passed).toBe(40 - report.grades.at(-1)!.count);
  });

  it('averages agree between the class and its sections', () => {
    expect(sum(report.sections.map((section) => section.marks))).toBeCloseTo(report.summary.mean);
  });

  it('ranks by marks, sharing a rank on a tie', () => {
    report.students.forEach((student) => {
      const above = report.students.filter((other) => other.total > student.total).length;
      expect(student.rank).toBe(above + 1);
    });
  });

  it('draws the class lines where the HSC does', () => {
    expect([75, 74.9, 60, 45, 35, 34.9, 0].map(gradeOf)).toEqual([
      'DISTINCTION',
      'FIRST',
      'FIRST',
      'SECOND',
      'PASS',
      'BELOW',
      'BELOW',
    ]);
  });

  it('has an honest median and deviation', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(deviation([2, 4, 4, 4, 5, 5, 7, 9])).toBe(2);
    expect([median([]), deviation([])]).toEqual([0, 0]);
  });

  it('says it in sentences', () => {
    const said = findings(report).join(' ');
    expect(said).toContain('40 of 43 registered students appeared (93% attendance).');
    expect(said).toContain('reached the pass mark of 35%');
  });
});

describe('the PDF', () => {
  const branding = {collegeName: 'Sandip University JC', appName: 'IT Practice', logo: null};

  it('is made for one student and for a full hall', async () => {
    const pages = async (size: number) =>
      (await PDFDocument.load(await buildExamReportPdf(sampleExam(size), branding))).getPageCount();
    expect(await pages(1)).toBeGreaterThanOrEqual(5);
    // Four students' detail to a page, not one: a hall is a file, not a book.
    expect(await pages(300)).toBeLessThan(120);
  });

  it('survives a name the built-in fonts cannot draw, and a broken logo', async () => {
    const report = sampleExam(3);
    report.students[0]!.name = 'आरव पाटील';
    const logo = {data: new Uint8Array([1, 2, 3]), mime: 'image/png'};
    const pdf = await buildExamReportPdf(report, {...branding, logo});
    expect(Buffer.from(pdf.slice(0, 5)).toString()).toBe('%PDF-');
  });
});
