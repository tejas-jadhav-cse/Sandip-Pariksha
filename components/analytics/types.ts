import type {Band} from './Chart';
import type {ActivityGrid} from '@/lib/analytics/activity-grid';
import type {PartOfDay} from '@/lib/analytics/greeting';

/**
 * What the analytics screens receive.
 *
 * Plain data, shaped on the server. A client component that took Prisma rows
 * would be one import away from shipping a teacher's private note or an
 * answer key to a browser; these types carry only what is drawn.
 */

export type PriorityCode = 'HIGH' | 'MEDIUM' | 'LOW';

export interface ChapterBarView {
  code: string;
  /** The chapter's own number, for Home's quick-start chips. */
  number?: number;
  /** Without the number, for the chips' accessible name. */
  title?: string;
  name: string;
  boardMarks: number;
  /** 0–1. */
  progress: number;
  accuracy: number | null;
  priority: PriorityCode;
}

export interface ConceptCellView {
  code: string;
  name: string;
  accuracy: number | null;
  band: Band;
}

export interface ChapterHeatView {
  code: string;
  name: string;
  accuracy: number | null;
  cells: ConceptCellView[];
}

export interface TypeBarView {
  label: string;
  accuracy: number | null;
  band: Band;
  /** The batch's own accuracy on this type, where a teacher is looking. */
  batchAccuracy?: number | null;
}

/** One submitted paper in a student's results: Home's last five, My progress's list. */
export interface ResultRowView {
  id: string;
  /** "18 Dec, 3:43 pm": with the time, so two papers on one day differ. */
  at: string;
  title: string;
  /**
   * The paper kind (`FULL_MOCK`, `LIVE`…), or null where the title already
   * says it — a generated mock is titled "Mock test · Science".
   */
  kind: string | null;
  /** "47 / 80". */
  score: string;
  /** Q7/Q8 still wait for a teacher: the score is Q1–Q6 so far. */
  pending: boolean;
}

export interface WeakConceptView {
  code: string;
  name: string;
  accuracy: number;
  band: Band;
}

export interface StudentHomeView {
  /** Scopes the browser-only notes to this student (D-121). Never sent anywhere. */
  userId: string;
  name: string;
  partOfDay: PartOfDay;
  /** "12th Science · Division A". */
  classLine: string;
  streak: number;
  activity: {grid: ActivityGrid; activeDays: number; weeks: number};
  /** Whole days to the board exam in Kolkata; null hides the countdown (D-121). */
  examDaysLeft: number | null;
  readiness: number;
  readinessDelta: number | null;
  mockAverage: string | null;
  testsTaken: number;
  fullMockCount: number;
  /** A timed paper opened and not handed in (lib/attempts/open.ts). */
  openPaper: {attemptId: string; title: string; status: string} | null;
  liveExam: {
    code: string;
    title: string;
    /** "10:45". */
    scheduledAt: string;
    totalMarks: number;
    durationMin: number | null;
    state: 'upcoming' | 'lobby' | 'live';
    /** The lobby lets them in: before the start, or back to their own paper. */
    canEnter: boolean;
  } | null;
  series: {
    name: string;
    done: number;
    total: number;
    closesAt: string | null;
    average: string | null;
    nextPaperId: string | null;
    nextPosition: number | null;
  } | null;
  weak: WeakConceptView[];
  chapters: ChapterBarView[];
  results: ResultRowView[];
}

/** My progress, v2 §6. Everything is plain, pre-formatted data. */
export interface StudentProgressView {
  activity: {grid: ActivityGrid; activeDays: number; weeks: number};
  streak: number;
  longestStreak: number;
  trend: {
    /** The attempt: each point links to its result. */
    key: string;
    title: string;
    date: string;
    percent: number;
    partial: boolean;
    classAverage: number | null;
  }[];
  classAverageShown: boolean;
  chapters: {
    code: string;
    name: string;
    accuracy: number | null;
    boardMarks: number;
    atRisk: number;
  }[];
  types: {type: string; label: string; name: string; accuracy: number | null; attempts: number}[];
  weak: {code: string; name: string; chapterName: string; accuracy: number}[];
  estimate: {
    low: number;
    high: number;
    total: number;
    /** Full papers newer than the ones used, still waiting for Q7/Q8. */
    waiting: number;
  } | null;
  /** Full papers waiting for Q7/Q8, for the empty estimate's line. */
  estimateWaiting: number;
  /** Every submitted paper, a page at a time. */
  results: {rows: ResultRowView[]; page: number; pages: number; total: number};
}
