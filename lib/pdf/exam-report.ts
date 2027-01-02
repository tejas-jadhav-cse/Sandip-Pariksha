import {
  PDFDocument,
  type PDFFont,
  type PDFImage,
  type PDFPage,
  type RGB,
  StandardFonts,
  rgb,
} from 'pdf-lib';
import {answerText} from '../live/question-analysis';
import {
  type ExamReport,
  GRADES,
  type GradeKey,
  PASS_PERCENT,
  type Share,
  findings,
  gradeLabel,
  percentOf,
} from '../live/exam-report';

/**
 * The academic report of a live exam, as a document to print, sign and show
 * to management (D-173).
 *
 * Cover and summary, the charts, performance by section, chapter and
 * difficulty, the merit list and who needs help, every student's result,
 * question analysis, integrity, a page of detail on each student, and how the
 * figures were worked out with places to sign.
 *
 * Charts are drawn as vectors, so they print sharp at any size. Every bar and
 * slice carries its number: the report has to survive a black-and-white
 * photocopier, so nothing is told by colour alone.
 */

const PAGE = {width: 595.28, height: 841.89};
const MARGIN = 48;
const WIDTH = PAGE.width - MARGIN * 2;
const TOP = PAGE.height - 66;
const BOTTOM = 56;

const hex = (value: string): RGB =>
  rgb(
    parseInt(value.slice(1, 3), 16) / 255,
    parseInt(value.slice(3, 5), 16) / 255,
    parseInt(value.slice(5, 7), 16) / 255,
  );
const INK = hex('#191919');
const MUTED = hex('#5c5c5c');
const RULE = hex('#d9d9d9');
const SHADE = hex('#f3f5f8');
const WHITE = rgb(1, 1, 1);
const BAR = hex('#257de0');
const TRACK = hex('#e7edf5');
const NAVY = hex('#0e3d7e');
/** One hue, dark to light, for the four passing classes; red is below the mark. */
const GRADE_COLOUR: Record<GradeKey, RGB> = {
  DISTINCTION: NAVY,
  FIRST: hex('#2370cd'),
  SECOND: hex('#519ced'),
  PASS: hex('#84b9f3'),
  BELOW: hex('#dc3c3d'),
};

/** The built-in fonts are WinAnsi: anything else must not reach them. */
function printable(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .replace(/[^\u0020-\u007e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]/g, '?');
}

/** At most one decimal: 62, 61.5. */
const num = (value: number): string => String(Math.round(value * 10) / 10);
const pct = (value: number): string => `${Math.round(value)}%`;

const ZONE = 'Asia/Kolkata';
const date = (value: Date | null) =>
  value ? new Intl.DateTimeFormat('en-GB', {dateStyle: 'long', timeZone: ZONE}).format(value) : '-';
const time = (value: Date | null) =>
  value
    ? new Intl.DateTimeFormat('en-GB', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
        timeZone: ZONE,
      }).format(value)
    : '-';

const EVENT_NAMES: Record<string, string> = {
  FULLSCREEN_EXIT: 'Left full screen',
  TAB_SWITCH: 'Switched tab',
  WINDOW_BLUR: 'Left the window',
  COPY: 'Tried to copy',
  PASTE: 'Tried to paste',
  CONTEXT_MENU: 'Opened the right-click menu',
  DEVTOOLS: 'Opened developer tools',
  BLOCKED_KEY: 'Pressed a blocked key',
  DISCONNECT: 'Lost the connection',
  RECONNECT: 'Came back after losing the connection',
  SECOND_LOGIN: 'Tried to sign in twice',
};
const ENDED_BY: Record<string, string> = {
  USER: 'Submitted',
  TIMER: 'Time ran out',
  WARNING_LIMIT: 'Warning limit',
  FACULTY_END: 'Exam ended',
  FACULTY_FORCE: 'By teacher',
};

interface Column<T> {
  label: string;
  width: number;
  align?: 'left' | 'right';
  value: (row: T) => string;
  isBold?: boolean;
}

interface Fonts {
  body: PDFFont;
  bold: PDFFont;
  serif: PDFFont;
  serifBold: PDFFont;
}

/** A cursor that moves down the page and starts a new one when it runs out. */
class Sheet {
  page!: PDFPage;
  y = 0;

  constructor(
    private pdf: PDFDocument,
    readonly fonts: Fonts,
  ) {
    this.newPage();
  }

  newPage(): void {
    this.page = this.pdf.addPage([PAGE.width, PAGE.height]);
    this.y = TOP;
  }

  room(height: number): void {
    if (this.y - height < BOTTOM) this.newPage();
  }

  fit(value: string, font: PDFFont, size: number, max: number): string {
    const clean = printable(value);
    if (font.widthOfTextAtSize(clean, size) <= max) return clean;
    let cut = clean;
    while (cut.length > 1 && font.widthOfTextAtSize(`${cut}…`, size) > max) cut = cut.slice(0, -1);
    return `${cut.trimEnd()}…`;
  }

  text(
    value: string,
    x: number,
    y: number,
    options: {
      size?: number;
      font?: PDFFont;
      colour?: RGB;
      align?: 'left' | 'right' | 'center';
      max?: number;
    } = {},
  ): void {
    const {size = 9, font = this.fonts.body, colour = INK, align = 'left', max} = options;
    const shown = max ? this.fit(value, font, size, max) : printable(value);
    const width = font.widthOfTextAtSize(shown, size);
    const left = align === 'right' ? x - width : align === 'center' ? x - width / 2 : x;
    this.page.drawText(shown, {x: left, y, size, font, color: colour});
  }

  lines(value: string, font: PDFFont, size: number, max: number): string[] {
    const out: string[] = [];
    let line = '';
    for (const word of printable(value).split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > max) {
        out.push(line);
        line = word;
      } else line = next;
    }
    if (line) out.push(line);
    return out;
  }

  paragraph(value: string, options: {size?: number; bullet?: boolean; colour?: RGB} = {}): void {
    const {size = 10, bullet = false, colour = INK} = options;
    const left = MARGIN + (bullet ? 12 : 0);
    const lines = this.lines(value, this.fonts.serif, size, WIDTH - (bullet ? 12 : 0));
    this.room(lines.length * (size + 4));
    lines.forEach((line, index) => {
      if (bullet && index === 0) {
        this.text('•', MARGIN + 2, this.y, {size, font: this.fonts.serif, colour});
      }
      this.text(line, left, this.y, {size, font: this.fonts.serif, colour});
      this.y -= size + 4;
    });
    this.y -= 2;
  }

  /** A numbered section heading; `keep` is what must fit under it. */
  heading(value: string, keep = 90): void {
    this.room(keep + 30);
    if (this.y < TOP) this.y -= 14;
    this.text(value, MARGIN, this.y, {size: 14, font: this.fonts.serifBold, colour: NAVY});
    this.y -= 7;
    this.page.drawLine({
      start: {x: MARGIN, y: this.y},
      end: {x: MARGIN + WIDTH, y: this.y},
      thickness: 0.8,
      color: NAVY,
    });
    this.y -= 17;
  }

  note(value: string): void {
    for (const line of this.lines(value, this.fonts.body, 8, WIDTH)) {
      this.room(12);
      this.text(line, MARGIN, this.y, {size: 8, colour: MUTED});
      this.y -= 11;
    }
    this.y -= 5;
  }

  /** A table that repeats its heading on every page it runs on to. */
  table<T>(columns: readonly Column<T>[], rows: readonly T[], size = 8): void {
    const height = size + 7;
    const scale = WIDTH / columns.reduce((sum, column) => sum + column.width, 0);
    const edges: number[] = [];
    columns.reduce((x, column) => {
      edges.push(x);
      return x + column.width * scale;
    }, MARGIN);

    const cell = (column: Column<T>, index: number, value: string, font: PDFFont, colour: RGB) => {
      const width = column.width * scale;
      const x = column.align === 'right' ? edges[index]! + width - 4 : edges[index]! + 4;
      this.text(value, x, this.y, {size, font, colour, align: column.align, max: width - 8});
    };
    const header = () => {
      this.page.drawRectangle({
        x: MARGIN,
        y: this.y - 5,
        width: WIDTH,
        height: height + 1,
        color: NAVY,
      });
      columns.forEach((column, index) => cell(column, index, column.label, this.fonts.bold, WHITE));
      this.y -= height + 1;
    };

    this.room(height * 3);
    header();
    rows.forEach((row, rowIndex) => {
      if (this.y - height < BOTTOM) {
        this.newPage();
        header();
      }
      if (rowIndex % 2 === 1) {
        this.page.drawRectangle({
          x: MARGIN,
          y: this.y - 5,
          width: WIDTH,
          height,
          color: SHADE,
        });
      }
      columns.forEach((column, index) =>
        cell(
          column,
          index,
          column.value(row),
          column.isBold ? this.fonts.bold : this.fonts.body,
          INK,
        ),
      );
      this.y -= height;
    });
    this.page.drawLine({
      start: {x: MARGIN, y: this.y + size - 2},
      end: {x: MARGIN + WIDTH, y: this.y + size - 2},
      thickness: 0.6,
      color: RULE,
    });
    this.y -= 8;
  }

  /** A pie beside its key; each slice's count and share are in the key. */
  pie(
    title: string,
    slices: readonly {label: string; count: number; colour: RGB}[],
    x: number,
    top: number,
    width: number,
  ): void {
    const radius = 46;
    const cx = x + radius + 4;
    const cy = top - 24 - radius;
    const total = slices.reduce((sum, slice) => sum + slice.count, 0);
    this.text(title, x, top, {size: 10, font: this.fonts.bold});

    let turn = 0;
    const shown = slices.filter((slice) => slice.count > 0);
    for (const slice of shown) {
      const share = slice.count / total;
      if (shown.length === 1) {
        this.page.drawCircle({x: cx, y: cy, size: radius, color: slice.colour});
        break;
      }
      const point = (at: number) => {
        const angle = at * Math.PI * 2 - Math.PI / 2;
        return `${(radius * Math.cos(angle)).toFixed(3)} ${(radius * Math.sin(angle)).toFixed(3)}`;
      };
      // A white edge keeps neighbouring slices apart on a photocopy.
      this.page.drawSvgPath(
        `M 0 0 L ${point(turn)} A ${radius} ${radius} 0 ${share > 0.5 ? 1 : 0} 1 ${point(turn + share)} Z`,
        {x: cx, y: cy, color: slice.colour, borderColor: WHITE, borderWidth: 1.5},
      );
      turn += share;
    }

    const keyX = cx + radius + 14;
    const keyWidth = x + width - keyX;
    let y = cy + (slices.length - 1) * 8 - 3;
    for (const slice of slices) {
      this.page.drawRectangle({x: keyX, y: y - 1, width: 8, height: 8, color: slice.colour});
      this.text(slice.label, keyX + 13, y, {size: 8, max: keyWidth - 60});
      this.text(`${slice.count} (${pct(total ? (slice.count / total) * 100 : 0)})`, x + width, y, {
        size: 8,
        font: this.fonts.bold,
        align: 'right',
      });
      y -= 16;
    }
  }

  /** Columns for the spread of marks, with the count on each. */
  columns(
    title: string,
    bars: readonly {label: string; value: number}[],
    axis: string,
    height = 110,
  ): void {
    this.room(height + 52);
    this.text(title, MARGIN, this.y, {size: 10, font: this.fonts.bold});
    const base = this.y - height - 20;
    const max = Math.max(1, ...bars.map((bar) => bar.value));
    const step = WIDTH / bars.length;
    bars.forEach((bar, index) => {
      const tall = (bar.value / max) * height;
      const x = MARGIN + index * step + step * 0.16;
      const wide = step * 0.68;
      if (tall > 0) {
        this.page.drawRectangle({x, y: base, width: wide, height: tall, color: BAR});
        this.text(String(bar.value), x + wide / 2, base + tall + 4, {
          size: 8,
          font: this.fonts.bold,
          align: 'center',
        });
      }
      this.text(bar.label, x + wide / 2, base - 11, {size: 7.5, colour: MUTED, align: 'center'});
    });
    this.page.drawLine({
      start: {x: MARGIN, y: base},
      end: {x: MARGIN + WIDTH, y: base},
      thickness: 0.8,
      color: MUTED,
    });
    this.text(axis, MARGIN + WIDTH / 2, base - 23, {size: 8, colour: MUTED, align: 'center'});
    this.y = base - 42;
  }

  /** Horizontal bars of a percentage, on a full-width track. */
  bars(title: string, rows: readonly {label: string; percent: number; detail: string}[]): void {
    const row = 17;
    this.room(rows.length * row + 24);
    this.text(title, MARGIN, this.y, {size: 10, font: this.fonts.bold});
    this.y -= 18;
    const label = 190;
    const detail = 100;
    const track = WIDTH - label - detail;
    for (const entry of rows) {
      this.text(entry.label, MARGIN, this.y, {size: 8.5, max: label - 10});
      this.page.drawRectangle({
        x: MARGIN + label,
        y: this.y - 1,
        width: track,
        height: 9,
        color: TRACK,
      });
      this.page.drawRectangle({
        x: MARGIN + label,
        y: this.y - 1,
        width: Math.max(0, Math.min(1, entry.percent / 100)) * track,
        height: 9,
        color: BAR,
      });
      this.text(pct(entry.percent), MARGIN + label + track + 34, this.y, {
        size: 8.5,
        font: this.fonts.bold,
        align: 'right',
      });
      this.text(entry.detail, MARGIN + WIDTH, this.y, {size: 8, colour: MUTED, align: 'right'});
      this.y -= row;
    }
    this.y -= 8;
  }
}

export interface ReportBranding {
  collegeName: string;
  appName: string;
  /** PNG or JPEG bytes; anything else is left out. */
  logo: {data: Uint8Array; mime: string} | null;
}

export async function buildExamReportPdf(
  report: ExamReport,
  branding: ReportBranding,
  now: Date = new Date(),
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${report.title} - examination report`);
  pdf.setAuthor(branding.collegeName);
  pdf.setCreator(branding.appName);

  const fonts: Fonts = {
    body: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    serif: await pdf.embedFont(StandardFonts.TimesRoman),
    serifBold: await pdf.embedFont(StandardFonts.TimesRomanBold),
  };
  const sheet = new Sheet(pdf, fonts);

  await cover(pdf, sheet, report, branding, now);
  charts(sheet, report);
  breakdown(sheet, report);
  merit(sheet, report);
  results(sheet, report);
  questions(sheet, report);
  integrity(sheet, report);
  eachStudent(sheet, report);
  closing(sheet);

  // Running heads last, when the number of pages is known.
  const pages = pdf.getPages();
  pages.forEach((page, index) => {
    sheet.page = page;
    if (index > 0) {
      sheet.text(branding.collegeName, MARGIN, PAGE.height - 36, {size: 8, colour: MUTED});
      sheet.text(`${report.title} · ${report.code}`, MARGIN + WIDTH, PAGE.height - 36, {
        size: 8,
        colour: MUTED,
        align: 'right',
      });
      page.drawLine({
        start: {x: MARGIN, y: PAGE.height - 43},
        end: {x: MARGIN + WIDTH, y: PAGE.height - 43},
        thickness: 0.5,
        color: RULE,
      });
    }
    sheet.text(`Generated ${date(now)}, ${time(now)}`, MARGIN, 30, {size: 8, colour: MUTED});
    sheet.text(`Page ${index + 1} of ${pages.length}`, MARGIN + WIDTH, 30, {
      size: 8,
      colour: MUTED,
      align: 'right',
    });
  });

  return pdf.save();
}

async function embedLogo(pdf: PDFDocument, logo: ReportBranding['logo']): Promise<PDFImage | null> {
  if (!logo) return null;
  try {
    if (logo.mime === 'image/png') return await pdf.embedPng(logo.data);
    if (logo.mime === 'image/jpeg') return await pdf.embedJpg(logo.data);
  } catch {
    // A logo the PDF cannot hold is not worth losing the report over.
  }
  return null;
}

async function cover(
  pdf: PDFDocument,
  sheet: Sheet,
  report: ExamReport,
  branding: ReportBranding,
  now: Date,
): Promise<void> {
  const {fonts} = sheet;
  const centre = PAGE.width / 2;
  const logo = await embedLogo(pdf, branding.logo);
  sheet.y = PAGE.height - 60;
  if (logo) {
    const size = logo.scaleToFit(150, 52);
    sheet.page.drawImage(logo, {
      x: centre - size.width / 2,
      y: sheet.y - size.height + 10,
      ...size,
    });
    sheet.y -= size.height + 12;
  }
  sheet.text(branding.collegeName, centre, sheet.y, {
    size: 17,
    font: fonts.serifBold,
    align: 'center',
    max: WIDTH,
  });
  sheet.y -= 18;
  sheet.text(`Department of ${report.subject}`, centre, sheet.y, {
    size: 11,
    font: fonts.serif,
    colour: MUTED,
    align: 'center',
    max: WIDTH,
  });
  sheet.y -= 34;
  sheet.text('EXAMINATION REPORT', centre, sheet.y, {
    size: 12,
    font: fonts.bold,
    colour: NAVY,
    align: 'center',
  });
  sheet.y -= 24;
  for (const line of sheet.lines(report.title, fonts.serifBold, 20, WIDTH).slice(0, 3)) {
    sheet.text(line, centre, sheet.y, {size: 20, font: fonts.serifBold, align: 'center'});
    sheet.y -= 24;
  }
  sheet.y -= 10;

  const used =
    report.startedAt && report.endedAt
      ? `${time(report.startedAt)} to ${time(report.endedAt)}`
      : time(report.startedAt);
  const facts: [string, string][] = [
    ['Course', report.courseName],
    ['Exam code', report.code],
    ['Batches', report.batches.join(', ') || '-'],
    ['Maximum marks', num(report.totalMarks)],
    ['Date', date(report.startedAt)],
    ['Time allowed', report.durationMin ? `${report.durationMin} minutes` : '-'],
    ['Held', used],
    ['Questions printed', String(report.questionCount)],
    ['Conducted by', report.teacher],
    ['Report date', date(now)],
  ];
  const half = WIDTH / 2;
  facts.forEach(([label, value], index) => {
    const x = MARGIN + (index % 2) * half;
    if (index % 2 === 0) {
      sheet.page.drawLine({
        start: {x: MARGIN, y: sheet.y + 13},
        end: {x: MARGIN + WIDTH, y: sheet.y + 13},
        thickness: 0.5,
        color: RULE,
      });
    }
    sheet.text(label, x, sheet.y, {size: 9, colour: MUTED});
    sheet.text(value, x + 92, sheet.y, {size: 9, font: fonts.bold, max: half - 100});
    if (index % 2 === 1) sheet.y -= 20;
  });
  sheet.y -= 12;

  // --- The figures everybody asks for first ---------------------------------
  const {summary} = report;
  const share = (part: number, whole: number) => pct(whole > 0 ? (part / whole) * 100 : 0);
  const tiles: [string, string, string][] = [
    [
      'Attendance',
      share(summary.appeared, summary.registered),
      `${summary.appeared} of ${summary.registered}`,
    ],
    ['Pass percentage', share(summary.passed, summary.appeared), `${summary.passed} passed`],
    ['Class average', num(summary.mean), `out of ${num(report.totalMarks)}`],
    ['Highest', num(summary.highest), `lowest ${num(summary.lowest)}`],
  ];
  const gap = 10;
  const wide = (WIDTH - gap * (tiles.length - 1)) / tiles.length;
  tiles.forEach(([label, value, hint], index) => {
    const x = MARGIN + index * (wide + gap);
    sheet.page.drawRectangle({x, y: sheet.y - 62, width: wide, height: 70, color: SHADE});
    sheet.text(label, x + 10, sheet.y - 8, {size: 8.5, colour: MUTED});
    sheet.text(value, x + 10, sheet.y - 34, {size: 21, font: fonts.serifBold, colour: NAVY});
    sheet.text(hint, x + 10, sheet.y - 51, {size: 8.5, colour: MUTED});
  });
  sheet.y -= 88;

  sheet.heading('1. Summary of findings');
  for (const finding of findings(report)) sheet.paragraph(finding, {bullet: true, size: 10.5});
}

function charts(sheet: Sheet, report: ExamReport): void {
  const {summary} = report;
  sheet.newPage();
  sheet.heading('2. Result at a glance');

  const top = sheet.y;
  const half = (WIDTH - 24) / 2;
  sheet.pie(
    'Classes obtained',
    report.grades.map((grade) => ({
      label: grade.from > 0 ? `${grade.label} (${grade.from}%+)` : `Below ${PASS_PERCENT}%`,
      count: grade.count,
      colour: GRADE_COLOUR[grade.key],
    })),
    MARGIN,
    top,
    half + 24,
  );
  sheet.pie(
    'Attendance',
    [
      {label: 'Present', count: summary.appeared, colour: BAR},
      {label: 'Absent', count: summary.absent, colour: hex('#b9bec6')},
    ],
    MARGIN + half + 48,
    top,
    half - 24,
  );
  sheet.y = top - 146;

  sheet.columns(
    'How the marks are spread',
    report.bands.map((band, index) => ({
      // The last band takes full marks too.
      label: `${num(band.from)}${index === report.bands.length - 1 ? '-' : ' to <'}${num(band.to)}`,
      value: band.count,
    })),
    `Marks out of ${num(report.totalMarks)} (number of students on each bar)`,
  );

  sheet.table(
    [
      {label: 'Measure', width: 3, value: (row: [string, string, string]) => row[0], isBold: true},
      {label: 'Value', width: 2, value: (row) => row[1]},
      {label: 'What it says', width: 7, value: (row) => row[2]},
    ],
    [
      ['Mean', num(summary.mean), 'The average mark of everyone who appeared'],
      ['Median', num(summary.median), 'Half the class scored above this, half below'],
      ['Standard deviation', num(summary.deviation), 'How far marks usually are from the average'],
      ['Range', `${num(summary.lowest)} to ${num(summary.highest)}`, 'Lowest and highest marks'],
    ],
  );
}

function breakdown(sheet: Sheet, report: ExamReport): void {
  const detail = (share: Share) => `${num(share.marks)} / ${num(share.possible)}`;

  sheet.heading('3. Performance by question type', 130);
  sheet.bars(
    'Average marks gained',
    report.sections.map((section) => ({
      label: `${section.code}  ${section.name}`,
      percent: percentOf(section),
      detail: detail(section),
    })),
  );

  if (report.chapters.length > 0) {
    sheet.heading('4. Performance by chapter and difficulty', 130);
    sheet.note(
      'Measured on Q1 to Q6, which every student was asked in full. Q7 and Q8 offer a choice, so they are not split by chapter.',
    );
    sheet.bars(
      'Average marks gained, by chapter',
      report.chapters.map((chapter) => ({
        label: chapter.name,
        percent: percentOf(chapter),
        detail: detail(chapter),
      })),
    );
    sheet.bars(
      'Average marks gained, by difficulty',
      report.difficulty.map((entry) => ({
        label: `${entry.level === 'EASY' ? 'Easy' : entry.level === 'MEDIUM' ? 'Medium' : 'Hard'} (${entry.questions} ${entry.questions === 1 ? 'question' : 'questions'})`,
        percent: percentOf(entry),
        detail: detail(entry),
      })),
    );
  } else {
    sheet.heading('4. Performance by chapter and difficulty', 30);
    sheet.note('This paper has no Q1 to Q6 questions, so there is nothing to split by chapter.');
  }
}

function merit(sheet: Sheet, report: ExamReport): void {
  sheet.heading('5. Merit list');
  sheet.table(
    [
      {label: 'Rank', width: 1, align: 'right', value: (row) => String(row.rank), isBold: true},
      {label: 'Student', width: 5, value: (row) => row.name},
      {label: 'PRN', width: 3, value: (row) => row.prn},
      {label: 'Marks', width: 1.6, align: 'right', value: (row) => num(row.total)},
      {label: '%', width: 1.2, align: 'right', value: (row) => pct(row.percent)},
      {label: 'Class', width: 2.6, value: (row) => gradeLabel(row.grade)},
    ],
    report.students
      .filter((student) => student.rank <= 10 && student.percent >= PASS_PERCENT)
      .slice(0, 15),
  );

  const support = report.students.filter((student) => student.percent < PASS_PERCENT);
  sheet.heading('6. Students who need support', 50);
  if (support.length === 0) {
    sheet.note(`Everyone who appeared reached ${PASS_PERCENT}%.`);
    return;
  }
  sheet.note(
    `Below ${PASS_PERCENT}%, lowest marks first, with the chapter where each lost the largest share of marks.`,
  );
  sheet.table(
    [
      {label: 'Student', width: 4, value: (row) => row.name, isBold: true},
      {label: 'PRN', width: 2.6, value: (row) => row.prn},
      {label: 'Marks', width: 1.3, align: 'right', value: (row) => num(row.total)},
      {label: '%', width: 1, align: 'right', value: (row) => pct(row.percent)},
      {label: 'Weakest chapter', width: 5, value: (row) => row.weakest ?? '-'},
    ],
    [...support].reverse(),
  );
}

function results(sheet: Sheet, report: ExamReport): void {
  sheet.heading('7. Complete result');
  sheet.table(
    [
      {label: 'Rank', width: 1.1, align: 'right', value: (row) => String(row.rank)},
      {label: 'PRN', width: 2.7, value: (row) => row.prn},
      {label: 'Student', width: 4.2, value: (row) => row.name, isBold: true},
      {label: 'Div', width: 0.9, value: (row) => row.division},
      {label: 'Q1-Q6', width: 1.3, align: 'right', value: (row) => num(row.auto)},
      ...(report.hasManual
        ? [
            {
              label: 'Q7-Q8',
              width: 1.3,
              align: 'right' as const,
              value: (row: ExamReport['students'][number]) => num(row.manual),
            },
          ]
        : []),
      {label: 'Total', width: 1.2, align: 'right', value: (row) => num(row.total), isBold: true},
      {label: '%', width: 1.1, align: 'right', value: (row) => pct(row.percent)},
      {label: 'Class', width: 2.3, value: (row) => gradeLabel(row.grade)},
      {
        label: 'Min',
        width: 1,
        align: 'right',
        value: (row) => (row.minutes === null ? '-' : String(row.minutes)),
      },
    ],
    report.students,
    7.5,
  );

  sheet.heading(`8. Absent students (${report.absentees.length})`, 40);
  if (report.absentees.length === 0) sheet.note('Nobody was absent.');
  else {
    sheet.table(
      [
        {label: 'PRN', width: 3, value: (row) => row.prn},
        {label: 'Student', width: 6, value: (row) => row.name, isBold: true},
        {label: 'Division', width: 2, value: (row) => row.division},
      ],
      report.absentees,
    );
  }
}

function questions(sheet: Sheet, report: ExamReport): void {
  sheet.heading('9. Question analysis');
  sheet.note(
    'Correct: the share of students with full marks on the question. For Q7 and Q8 it is the average mark given, as a share of full marks, over the answers that were marked.',
  );
  sheet.table(
    [
      {label: 'No.', width: 1.3, value: (row) => row.label, isBold: true},
      {label: 'Question', width: 6.4, value: (row) => row.body},
      {
        label: 'Level',
        width: 1.4,
        value: (row) => row.difficulty.charAt(0) + row.difficulty.slice(1).toLowerCase(),
      },
      {label: 'Tried', width: 1.1, align: 'right', value: (row) => String(row.attempted)},
      {
        label: 'Correct',
        width: 1.3,
        align: 'right',
        value: (row) => (row.percent === null ? '-' : pct(row.percent)),
        isBold: true,
      },
      {
        label: 'Most common wrong answer',
        width: 4,
        value: (row) => {
          const wrong = row.wrongAnswers[0];
          return wrong ? `${answerText(wrong.answer)} (${wrong.count})` : '-';
        },
      },
    ],
    report.questions,
    7.5,
  );
}

function integrity(sheet: Sheet, report: ExamReport): void {
  sheet.heading('10. Conduct during the exam', 50);
  const {byType, students} = report.integrity;
  if (byType.length === 0) {
    sheet.note(
      'Nothing was recorded: no student left full screen, changed window or lost the connection.',
    );
    return;
  }
  sheet.table(
    [
      {label: 'What happened', width: 6, value: (row) => EVENT_NAMES[row.type] ?? row.type},
      {label: 'Times', width: 1.5, align: 'right', value: (row) => String(row.count), isBold: true},
    ],
    byType,
  );
  if (students.length === 0) return;
  sheet.table(
    [
      {label: 'Student with warnings', width: 5, value: (row) => row.name, isBold: true},
      {label: 'PRN', width: 3, value: (row) => row.prn},
      {label: 'Warnings', width: 1.5, align: 'right', value: (row) => String(row.warnings)},
      {
        label: 'How the paper ended',
        width: 3,
        value: (row) => ENDED_BY[row.submitReason ?? ''] ?? '-',
      },
    ],
    students,
  );
}

/** One card a student: marks by section, chapters as bars, and where to work. */
function eachStudent(sheet: Sheet, report: ExamReport): void {
  const {fonts} = sheet;
  sheet.heading('11. Performance of each student', 200);
  const chapterRows = report.chapters.length;
  const height = 92 + chapterRows * 13;

  for (const student of report.students) {
    sheet.room(height);
    const top = sheet.y;
    sheet.page.drawRectangle({x: MARGIN, y: top - 9, width: WIDTH, height: 22, color: SHADE});
    sheet.text(student.name, MARGIN + 8, top - 2, {size: 10.5, font: fonts.bold, max: 210});
    sheet.text(`${student.prn} · Div ${student.division}`, MARGIN + 226, top - 2, {
      size: 8.5,
      colour: MUTED,
      max: 130,
    });
    sheet.text(
      `${num(student.total)} / ${num(report.totalMarks)} · ${pct(student.percent)} · Rank ${student.rank}`,
      MARGIN + WIDTH - 8,
      top - 2,
      {size: 9.5, font: fonts.bold, colour: NAVY, align: 'right'},
    );

    // Marks by section, as a strip of cells.
    let y = top - 26;
    const cell = WIDTH / Math.max(1, report.sections.length);
    report.sections.forEach((section, index) => {
      const x = MARGIN + index * cell + cell / 2;
      const mine = student.sections[index]!;
      sheet.text(section.code, x, y, {size: 7.5, colour: MUTED, align: 'center'});
      sheet.text(`${num(mine.marks)}/${num(mine.possible)}`, x, y - 12, {
        size: 8.5,
        font: fonts.bold,
        align: 'center',
      });
    });
    y -= 30;

    report.chapters.forEach((chapter, index) => {
      const mine = student.chapters[index]!;
      const track = 190;
      const x = MARGIN + 200;
      sheet.text(chapter.name, MARGIN + 8, y, {size: 7.5, max: 184});
      sheet.page.drawRectangle({x, y: y - 0.5, width: track, height: 6.5, color: TRACK});
      sheet.page.drawRectangle({
        x,
        y: y - 0.5,
        width: (percentOf(mine) / 100) * track,
        height: 6.5,
        color: BAR,
      });
      sheet.text(`${num(mine.marks)} / ${num(mine.possible)}`, x + track + 44, y, {
        size: 7.5,
        align: 'right',
      });
      // The class average beside it, so the bar means something.
      sheet.text(`class ${num(chapter.marks)}`, MARGIN + WIDTH - 8, y, {
        size: 7.5,
        colour: MUTED,
        align: 'right',
      });
      y -= 13;
    });

    const about = [
      gradeLabel(student.grade),
      `answered ${student.answered} of ${report.questionCount} printed`,
      student.minutes === null ? null : `${student.minutes} min used`,
      student.warnings > 0
        ? `${student.warnings} ${student.warnings === 1 ? 'warning' : 'warnings'}`
        : null,
    ].filter(Boolean);
    sheet.text(about.join(' · '), MARGIN + 8, y - 2, {size: 8, colour: MUTED, max: WIDTH - 16});
    if (student.strongest && student.weakest) {
      sheet.text(
        `Strongest: ${student.strongest}. Work on: ${student.weakest}.`,
        MARGIN + 8,
        y - 14,
        {size: 8, max: WIDTH - 16},
      );
    }
    sheet.y = top - height;
  }
}

function closing(sheet: Sheet): void {
  sheet.heading('12. How the figures are worked out', 190);
  const notes = [
    `Classes follow the HSC scheme: ${GRADES.filter((grade) => grade.from > 0)
      .map((grade) => `${grade.label} from ${grade.from}%`)
      .join(', ')}.`,
    'Q1 to Q6 are marked by the system. Q7 and Q8 are marked by the faculty, and this report exists only because every one of those answers has been marked.',
    'Students with equal marks share a rank. Averages are over the students who appeared.',
    'If a mark is changed later, a newly downloaded report shows the change.',
  ];
  for (const note of notes) sheet.paragraph(note, {bullet: true});

  sheet.room(80);
  sheet.y -= 52;
  const signatures = ['Subject teacher', 'Head of department', 'Principal'];
  const wide = WIDTH / signatures.length;
  signatures.forEach((label, index) => {
    const x = MARGIN + index * wide;
    sheet.page.drawLine({
      start: {x: x + 8, y: sheet.y},
      end: {x: x + wide - 8, y: sheet.y},
      thickness: 0.7,
      color: INK,
    });
    sheet.text(label, x + wide / 2, sheet.y - 13, {size: 9, align: 'center'});
  });
  sheet.y -= 24;
}
