/** Client-safe view models for the live-exam screens. */

export interface PaperOption {
  id: string;
  title: string;
  kind: string;
  streamId: string;
  streamName: string;
  totalMarks: number;
  durationMin: number | null;
  questions: number;
  /** Questions already in the practice bank: students may have seen them. */
  alreadyPublic: number;
}

export interface BatchOption {
  id: string;
  name: string;
  /** A batch belongs to one course; only that course's papers suit it. */
  streamId: string;
  students: number;
}
