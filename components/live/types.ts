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

/** What the §13.3 upload route reports back before anything is created. */
export interface UploadPreview {
  id: string;
  title: string;
  items: number;
  errors: number;
  coverProblems: string[];
  sections: {section: string; found: number; expected: number; ok: boolean}[];
  valid: boolean;
}
