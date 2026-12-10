/** Client-safe view models for the live-exam screens. */

export interface PaperOption {
  id: string;
  title: string;
  streamName: string;
  totalMarks: number;
  durationMin: number | null;
  /** Questions already in the practice bank: students may have seen them. */
  alreadyPublic: number;
}

export interface BatchOption {
  id: string;
  name: string;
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
