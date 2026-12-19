import {prisma} from '../prisma';
import {normaliseExamCode} from './code-format';
import {liveDuration} from './service';

/**
 * What the instructions page shows about a live exam (v2 §5.2.3): its name,
 * subject, date, duration, total marks and the sections with their marks.
 *
 * Section marks are what the section is worth on the paper, not the sum of
 * every question printed: Q7 shows 8 and counts any 5 (spec §2.1), and each
 * Q8 part is one of two OR options.
 */

export interface SectionMarks {
  section: string;
  questions: number;
  marks: number;
}

export interface LiveInstructions {
  code: string;
  title: string;
  /** The course ("XII Science"); the page words the subject line in the UI language. */
  course: string;
  scheduledAt: Date;
  durationMin: number | null;
  totalMarks: number;
  sections: SectionMarks[];
}

export async function liveInstructions(typed: string): Promise<LiveInstructions | null> {
  const exam = await prisma.liveExam.findUnique({
    where: {code: normaliseExamCode(typed)},
    select: {
      code: true,
      title: true,
      scheduledAt: true,
      rules: true,
      paper: {
        select: {
          durationMin: true,
          totalMarks: true,
          stream: {select: {name: true}},
          items: {select: {section: true, questionId: true, orGroup: true}},
        },
      },
    },
  });
  if (!exam) return null;

  const questions = await prisma.question.findMany({
    where: {id: {in: exam.paper.items.map((item) => item.questionId)}},
    select: {id: true, marks: true},
  });
  const marksOf = new Map(questions.map((question) => [question.id, question.marks]));

  const bySection = new Map<string, number[]>();
  for (const item of exam.paper.items) {
    // Q8A and Q8B are printed as one "Q8" with two parts.
    const key = item.section.startsWith('Q8') ? 'Q8' : item.section;
    const list = bySection.get(key) ?? [];
    list.push(marksOf.get(item.questionId) ?? 0);
    bySection.set(key, list);
  }

  const parts8 = new Set(
    exam.paper.items.filter((item) => item.section.startsWith('Q8')).map((item) => item.section),
  );

  const sections = [...bySection.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'en', {numeric: true}))
    .map(([section, marks]) => {
      const each = marks[0] ?? 0;
      const counted =
        section === 'Q7'
          ? Math.min(5, marks.length) * each
          : section === 'Q8'
            ? parts8.size * each
            : marks.reduce((total, value) => total + value, 0);
      return {section, questions: marks.length, marks: counted};
    });

  return {
    code: exam.code,
    title: exam.title,
    course: exam.paper.stream.name,
    scheduledAt: exam.scheduledAt,
    durationMin: liveDuration(exam.rules, exam.paper.durationMin),
    totalMarks: exam.paper.totalMarks,
    sections,
  };
}
