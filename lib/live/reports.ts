import {AttemptStatus, LiveState} from '@prisma/client';
import {prisma} from '../prisma';
import type {Blueprint} from '../engine/blueprint';
import {type ExamReport, type ReportState, buildExamReport, reportState} from './exam-report';
import {liveExamPapers, liveReport} from './report';
import {liveContext} from './runtime';

/**
 * Which live exams have a report, and the report itself (D-173).
 *
 * A report exists from the moment the last Q7/Q8 answer that counts is
 * marked; nobody has to press anything. It is worked out from the stored
 * papers whenever it is opened, so a mark changed by a re-check is in the
 * next copy, and an old exam's report is always there.
 */

export interface ReportRow {
  id: string;
  title: string;
  code: string;
  courseName: string;
  batches: string[];
  endedAt: Date | null;
  state: Exclude<ReportState, 'notEnded'>;
  /** Papers handed in, and how many of them still wait for a mark. */
  papers: number;
  waiting: number;
  /** Average of the finished totals, out of `totalMarks`. */
  average: number | null;
  totalMarks: number;
  paperId: string;
}

/** Every live exam that has ended, newest first. */
export async function reportRows(limit = 200): Promise<ReportRow[]> {
  const exams = await prisma.liveExam.findMany({
    where: {state: LiveState.ENDED},
    orderBy: [{endedAt: {sort: 'desc', nulls: 'last'}}, {scheduledAt: 'desc'}],
    take: limit,
    select: {
      id: true,
      title: true,
      code: true,
      batchIds: true,
      endedAt: true,
      paperId: true,
      paper: {select: {totalMarks: true, stream: {select: {name: true}}}},
    },
  });
  const ids = exams.map((exam) => exam.id);
  const [groups, batches] = await Promise.all([
    prisma.attempt.groupBy({
      by: ['liveExamId', 'manualPending'],
      where: {liveExamId: {in: ids}, status: AttemptStatus.SUBMITTED, isPreview: false},
      _count: {_all: true},
      _avg: {scoreTotal: true},
    }),
    prisma.batch.findMany({
      where: {id: {in: [...new Set(exams.flatMap((exam) => exam.batchIds))]}},
      select: {id: true, name: true},
    }),
  ]);
  const nameOf = new Map(batches.map((batch) => [batch.id, batch.name]));

  return exams.map((exam) => {
    const mine = groups.filter((group) => group.liveExamId === exam.id);
    const waiting = mine.find((group) => group.manualPending)?._count._all ?? 0;
    const papers = mine.reduce((sum, group) => sum + group._count._all, 0);
    return {
      id: exam.id,
      title: exam.title,
      code: exam.code,
      courseName: exam.paper.stream.name,
      batches: exam.batchIds.flatMap((id) => nameOf.get(id) ?? []),
      endedAt: exam.endedAt,
      state: reportState({ended: true, papers, waiting}) as ReportRow['state'],
      papers,
      waiting,
      average: waiting > 0 ? null : (mine[0]?._avg.scoreTotal ?? null),
      totalMarks: exam.paper.totalMarks,
      paperId: exam.paperId,
    };
  });
}

/** Where one exam's report stands. */
export async function reportStateOf(id: string, ended: boolean): Promise<ReportState> {
  const where = {liveExamId: id, status: AttemptStatus.SUBMITTED, isPreview: false};
  const [papers, waiting] = await Promise.all([
    prisma.attempt.count({where}),
    prisma.attempt.count({where: {...where, manualPending: true}}),
  ]);
  return reportState({ended, papers, waiting});
}

/** The whole report, or why there is none yet; null when there is no such exam. */
export async function examReport(
  id: string,
): Promise<{ok: true; report: ExamReport} | {ok: false; state: ReportState} | null> {
  const context = await liveContext(id);
  if (!context) return null;
  const state = await reportStateOf(context.id, context.state === LiveState.ENDED);
  if (state !== 'ready') return {ok: false, state};

  const [live, papers, exam, batches] = await Promise.all([
    liveReport(context),
    liveExamPapers(context),
    prisma.liveExam.findUniqueOrThrow({
      where: {id: context.id},
      select: {
        createdById: true,
        paper: {
          select: {
            stream: {
              select: {
                name: true,
                subjects: {
                  select: {
                    name: true,
                    blueprints: {where: {version: {status: 'ACTIVE'}}, select: {data: true}},
                  },
                },
              },
            },
          },
        },
      },
    }),
    prisma.batch.findMany({where: {id: {in: context.batchIds}}, select: {name: true}}),
  ]);
  const teacher = await prisma.user.findUnique({
    where: {id: exam.createdById},
    select: {loginId: true, role: true, faculty: {select: {name: true}}},
  });
  const subject = exam.paper.stream.subjects.find((entry) => entry.blueprints.length > 0);

  return {
    ok: true,
    report: buildExamReport({
      exam: {
        courseName: exam.paper.stream.name,
        subject: subject?.name ?? context.subject,
        batches: batches.map((batch) => batch.name),
        teacher:
          teacher?.faculty?.name ?? (teacher?.role === 'SUPER_ADMIN' ? 'Administrator' : '-'),
        durationMin: context.durationMin,
      },
      live,
      papers,
      blueprint: (subject?.blueprints[0]?.data as unknown as Blueprint | undefined)?.sections ?? [],
    }),
  };
}
