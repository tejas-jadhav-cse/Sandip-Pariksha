import {SECTION_CODES, type BlueprintSection} from '../engine/blueprint';
import {DIFFICULTIES, type Difficulty} from '../engine/difficulty';
import {countedMarks} from '../engine/paper';
import {type AnswerValue, isAttempted, isAutoChecked, manualTotal} from '../engine/score';
import type {LiveExamPapers, LiveReport} from './report';
import {
  type QuestionAnalysis,
  type QuestionStat,
  analyseLiveExam,
  distribution,
} from './question-analysis';

/**
 * The academic report of one live exam (D-173): everything the PDF prints,
 * worked out in memory from the same papers the control room reads.
 *
 * Pure. It is only ever asked for once every Q7 and Q8 answer that counts has
 * a mark (`reportState`), so each total here is final.
 *
 * Chapters and difficulty are measured on Q1–Q6, which every student was
 * asked in full: with Q7's choice and Q8's OR options, "marks available in
 * this chapter" would depend on what each student chose to answer.
 */

/** The Maharashtra HSC classes, as shares of the maximum marks. */
export const GRADES = [
  {key: 'DISTINCTION', label: 'Distinction', from: 75},
  {key: 'FIRST', label: 'First class', from: 60},
  {key: 'SECOND', label: 'Second class', from: 45},
  {key: 'PASS', label: 'Pass class', from: 35},
  {key: 'BELOW', label: 'Below pass mark', from: 0},
] as const;
export type GradeKey = (typeof GRADES)[number]['key'];
export const PASS_PERCENT = 35;

export function gradeOf(percent: number): GradeKey {
  return GRADES.find((grade) => percent >= grade.from)?.key ?? 'BELOW';
}

export const gradeLabel = (key: GradeKey): string =>
  GRADES.find((grade) => grade.key === key)!.label;

export type ReportState = 'ready' | 'checking' | 'noPapers' | 'notEnded';

/** Ready once the exam is over and nobody's paper waits for a mark. */
export function reportState(exam: {ended: boolean; papers: number; waiting: number}): ReportState {
  if (!exam.ended) return 'notEnded';
  if (exam.papers === 0) return 'noPapers';
  return exam.waiting > 0 ? 'checking' : 'ready';
}

export interface Share {
  marks: number;
  possible: number;
}

export interface SectionFigure extends Share {
  code: string;
  name: string;
  questions: number;
}

export interface ChapterFigure extends Share {
  code: string;
  name: string;
  questions: number;
}

export interface StudentFigure {
  rank: number;
  name: string;
  prn: string;
  division: string;
  auto: number;
  manual: number;
  total: number;
  percent: number;
  grade: GradeKey;
  minutes: number | null;
  warnings: number;
  submitReason: string | null;
  /** Questions answered, of those on the paper. */
  answered: number;
  sections: Share[];
  chapters: Share[];
  strongest: string | null;
  weakest: string | null;
}

export interface ExamReport {
  title: string;
  code: string;
  paperTitle: string;
  courseName: string;
  subject: string;
  batches: string[];
  teacher: string;
  startedAt: Date | null;
  endedAt: Date | null;
  durationMin: number | null;
  totalMarks: number;
  /** Questions printed. */
  questionCount: number;
  hasManual: boolean;
  summary: {
    registered: number;
    appeared: number;
    absent: number;
    highest: number;
    lowest: number;
    mean: number;
    median: number;
    deviation: number;
    passed: number;
  };
  grades: {key: GradeKey; label: string; from: number; count: number}[];
  bands: {from: number; to: number; count: number}[];
  /** Average marks per student, by section, chapter and difficulty. */
  sections: SectionFigure[];
  chapters: ChapterFigure[];
  difficulty: (Share & {level: Difficulty; questions: number})[];
  students: StudentFigure[];
  absentees: {name: string; prn: string; division: string}[];
  questions: (QuestionStat & {difficulty: Difficulty; percent: number | null})[];
  integrity: {
    byType: {type: string; count: number}[];
    students: {name: string; prn: string; warnings: number; submitReason: string | null}[];
  };
}

const SECTION_NAMES: Record<string, string> = {
  Q1: 'Fill in the blanks',
  Q2: 'True or false',
  Q3: 'One correct answer',
  Q4: 'Two correct answers',
  Q5: 'Three correct answers',
  Q6: 'Match the following',
  Q7: 'Short answers',
  Q8A: 'Code, part A',
  Q8B: 'Code, part B',
};

export const percentOf = (share: Share): number =>
  share.possible > 0 ? (share.marks / share.possible) * 100 : 0;

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function deviation(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

export function buildExamReport(input: {
  exam: Pick<ExamReport, 'courseName' | 'subject' | 'batches' | 'teacher' | 'durationMin'>;
  live: LiveReport;
  papers: LiveExamPapers;
  blueprint: readonly BlueprintSection[];
}): ExamReport {
  const {live, papers} = input;
  const {items, rules, shortAttempt} = papers;
  const bank = new Map(papers.questions.map((question) => [question.id, question]));
  const analysis: QuestionAnalysis = analyseLiveExam({...papers, totalMarks: live.totalMarks});
  const resultOf = new Map(live.results.map((row) => [row.userId, row]));

  // --- What the paper is made of --------------------------------------------
  const codes = SECTION_CODES.filter((code) => items.some((item) => item.section === code));
  const sections: SectionFigure[] = codes.map((code) => {
    const mine = items.filter((item) => item.section === code);
    const printed = mine.reduce((sum, item) => sum + (bank.get(item.questionId)?.marks ?? 0), 0);
    const definition = input.blueprint.find((entry) => entry.code === code);
    return {
      code,
      name: SECTION_NAMES[code] ?? code,
      questions: mine.length,
      marks: 0,
      possible: definition ? countedMarks(definition, mine.length, shortAttempt) : printed,
    };
  });

  const chapterMap = new Map<string, ChapterFigure & {number: number}>();
  const levels = new Map<Difficulty, Share & {questions: number}>();
  for (const item of items) {
    const question = bank.get(item.questionId);
    if (!question || !isAutoChecked(question.type)) continue;
    const chapter = question.concept.topic.chapter;
    const entry = chapterMap.get(chapter.code) ?? {
      code: chapter.code,
      number: chapter.number,
      name: `${chapter.number} ${chapter.name}`,
      questions: 0,
      marks: 0,
      possible: 0,
    };
    entry.questions += 1;
    entry.possible += question.marks;
    chapterMap.set(chapter.code, entry);
    const level = levels.get(question.difficulty) ?? {questions: 0, marks: 0, possible: 0};
    level.questions += 1;
    level.possible += question.marks;
    levels.set(question.difficulty, level);
  }
  const chapters = [...chapterMap.values()].sort((a, b) => a.number - b.number);

  // --- Each student ----------------------------------------------------------
  const students: StudentFigure[] = papers.attempts.flatMap((attempt) => {
    const result = resultOf.get(attempt.userId);
    if (!result) return [];
    const answers = new Map(attempt.answers.map((entry) => [entry.questionId, entry]));
    const attempted = (id: string) => isAttempted((answers.get(id)?.answer ?? null) as AnswerValue);

    const manual = manualTotal(
      items
        .filter((item) => !isAutoChecked(bank.get(item.questionId)?.type ?? 'FIB'))
        .map((item) => ({
          questionId: item.questionId,
          section: item.section,
          position: item.position,
          attempted: attempted(item.questionId),
          marksAwarded: answers.get(item.questionId)?.marksAwarded ?? null,
          checked: Boolean(answers.get(item.questionId)?.checkedAt),
        })),
      shortAttempt,
      rules,
    );
    const counts = new Set(manual.counted);

    const bySection = new Map<string, number>();
    const byChapter = new Map<string, number>();
    for (const item of items) {
      const question = bank.get(item.questionId);
      if (!question) continue;
      const auto = isAutoChecked(question.type);
      if (!auto && !counts.has(question.id)) continue;
      const marks = answers.get(question.id)?.marksAwarded ?? 0;
      bySection.set(item.section, (bySection.get(item.section) ?? 0) + marks);
      if (auto) {
        const code = question.concept.topic.chapter.code;
        byChapter.set(code, (byChapter.get(code) ?? 0) + marks);
        levels.get(question.difficulty)!.marks += marks;
      }
    }

    const mine = chapters.map((chapter) => ({
      name: chapter.name,
      marks: byChapter.get(chapter.code) ?? 0,
      possible: chapter.possible,
    }));
    const ordered = [...mine].sort((a, b) => percentOf(b) - percentOf(a));
    const differ = ordered.length > 1 && percentOf(ordered[0]!) > percentOf(ordered.at(-1)!);
    const total = attempt.scoreTotal ?? attempt.scoreAuto ?? 0;
    const percent = percentOf({marks: total, possible: live.totalMarks});

    return [
      {
        rank: 0,
        name: result.name,
        prn: result.prn,
        division: result.division,
        auto: attempt.scoreAuto ?? 0,
        manual: manual.marks,
        total,
        percent,
        grade: gradeOf(percent),
        minutes: result.minutesUsed,
        warnings: result.warnings,
        submitReason: result.submitReason,
        answered: items.filter((item) => attempted(item.questionId)).length,
        sections: sections.map((section) => ({
          marks: bySection.get(section.code) ?? 0,
          possible: section.possible,
        })),
        chapters: mine.map(({marks, possible}) => ({marks, possible})),
        strongest: differ ? ordered[0]!.name : null,
        weakest: differ ? ordered.at(-1)!.name : null,
      },
    ];
  });

  // Equal marks share a rank, and the next one counts everybody above: 1, 2, 2, 4.
  students.sort((a, b) => b.total - a.total || a.prn.localeCompare(b.prn));
  students.forEach((student, index) => {
    const above = students[index - 1];
    student.rank = above && above.total === student.total ? above.rank : index + 1;
  });

  const count = Math.max(1, students.length);
  sections.forEach((section, index) => {
    section.marks = students.reduce((sum, row) => sum + row.sections[index]!.marks, 0) / count;
  });
  chapters.forEach((chapter, index) => {
    chapter.marks = students.reduce((sum, row) => sum + row.chapters[index]!.marks, 0) / count;
  });

  const totals = students.map((student) => student.total);
  const byType = new Map<string, number>();
  for (const flag of live.flags) byType.set(flag.type, (byType.get(flag.type) ?? 0) + 1);

  return {
    ...input.exam,
    title: live.title,
    code: live.code,
    paperTitle: live.paperTitle,
    startedAt: live.startedAt,
    endedAt: live.endedAt,
    totalMarks: live.totalMarks,
    questionCount: items.length,
    hasManual: items.some((item) => !isAutoChecked(bank.get(item.questionId)?.type ?? 'FIB')),
    summary: {
      registered: students.length + live.absentees.length,
      appeared: students.length,
      absent: live.absentees.length,
      highest: totals.length ? Math.max(...totals) : 0,
      lowest: totals.length ? Math.min(...totals) : 0,
      mean: totals.reduce((sum, value) => sum + value, 0) / count,
      median: median(totals),
      deviation: deviation(totals),
      passed: students.filter((student) => student.percent >= PASS_PERCENT).length,
    },
    grades: GRADES.map((grade) => ({
      ...grade,
      count: students.filter((student) => student.grade === grade.key).length,
    })),
    bands: distribution(totals, live.totalMarks).bands,
    sections,
    chapters: chapters.map(({number: _number, ...chapter}) => chapter),
    difficulty: DIFFICULTIES.flatMap((level) => {
      const entry = levels.get(level);
      return entry ? [{level, ...entry, marks: entry.marks / count}] : [];
    }),
    students,
    absentees: live.absentees.map(({name, prn, division}) => ({name, prn, division})),
    questions: analysis.questions.map((question) => ({
      ...question,
      difficulty: bank.get(question.questionId)!.difficulty,
      // Q1–Q6: fully right. Q7/Q8: average marks, of the answers marked.
      percent:
        question.percentCorrect ??
        (question.averageMarks === null ? null : (question.averageMarks / question.marks) * 100),
    })),
    integrity: {
      byType: [...byType].map(([type, n]) => ({type, count: n})).sort((a, b) => b.count - a.count),
      students: students
        .filter((student) => student.warnings > 0)
        .sort((a, b) => b.warnings - a.warnings)
        .map(({name, prn, warnings, submitReason}) => ({name, prn, warnings, submitReason})),
    },
  };
}

/** Three to six plain sentences a principal can read instead of the tables. */
export function findings(report: ExamReport): string[] {
  const {summary} = report;
  const out: string[] = [];
  const share = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
  const one = (value: number) => String(Math.round(value * 10) / 10);

  out.push(
    `${summary.appeared} of ${summary.registered} registered students appeared (${share(summary.appeared, summary.registered)}% attendance).`,
    `The class average is ${one(summary.mean)} out of ${one(report.totalMarks)} (${share(summary.mean, report.totalMarks)}%); marks range from ${one(summary.lowest)} to ${one(summary.highest)}.`,
    `${summary.passed} of ${summary.appeared} students (${share(summary.passed, summary.appeared)}%) reached the pass mark of ${PASS_PERCENT}%.`,
  );

  const spread = (rows: readonly (Share & {name: string})[], what: string) => {
    const ordered = [...rows].sort((a, b) => percentOf(b) - percentOf(a));
    const best = ordered[0];
    const worst = ordered.at(-1);
    if (!best || !worst || Math.round(percentOf(best)) === Math.round(percentOf(worst))) return;
    out.push(
      `The strongest ${what} is ${best.name} (${Math.round(percentOf(best))}%) and the weakest is ${worst.name} (${Math.round(percentOf(worst))}%).`,
    );
  };
  spread(
    report.chapters.map((chapter) => ({...chapter, name: `chapter ${chapter.name}`})),
    'chapter in Q1-Q6',
  );
  spread(
    report.sections.map((section) => ({...section, name: `${section.code} ${section.name}`})),
    'question type',
  );

  const hard = report.questions.filter(
    (row) => row.percentCorrect !== null && row.percentCorrect < 30,
  );
  if (hard.length > 0) {
    out.push(
      `${hard.length} ${hard.length === 1 ? 'question was' : 'questions were'} answered correctly by fewer than 30% of the class and should be taught again: ${hard
        .slice(0, 8)
        .map((row) => row.label)
        .join(', ')}${hard.length > 8 ? ' and others' : ''}.`,
    );
  }
  return out;
}
