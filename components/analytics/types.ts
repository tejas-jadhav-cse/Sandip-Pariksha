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

export interface ResultRowView {
  id: string;
  at: string;
  title: string;
  kindKey: string;
  score: string;
  pending: boolean;
  batchAverage?: string | null;
  warnings?: number;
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
  liveExam: {
    code: string;
    title: string;
    scheduledAt: string;
    totalMarks: number;
    durationMin: number | null;
    open: boolean;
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
  estimate: {low: number; high: number; total: number} | null;
}
