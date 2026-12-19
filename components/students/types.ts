/**
 * What the students screen is given (spec §12.3).
 *
 * Plain, already-serialised shapes: the page is a server component and these
 * cross into client components, so no Date and no Prisma model travels here.
 */

export type StudentView = {
  userId: string;
  prn: string;
  fullName: string;
  className: string;
  streamCode: string;
  standard: number;
  division: string;
  batchNames: string[];
  batchIds: string[];
  /** ISO timestamp, or null for a student who has never signed in. */
  lastLoginAt: string | null;
  status: 'ACTIVE' | 'BLOCKED';
  /** Locked out by wrong passwords — a teacher can clear this. */
  isLocked: boolean;
};

export type FilterOptions = {
  standards: number[];
  streams: {code: string; name: string}[];
  divisions: string[];
  batches: {id: string; name: string}[];
  academicYears: {id: string; label: string}[];
};

/** What a printed slip is headed with (spec §13.6). */
export type SlipBrandingView = {
  collegeName: string;
  appName: string;
  website: string;
};

export type ImportErrorView = {
  rowNumber: number;
  prn: string | null;
  fullName: string | null;
  problem: string;
};

export type ImportView = {
  id: string;
  fileName: string;
  totalRows: number;
  ready: number;
  existing: number;
  errors: ImportErrorView[];
  unknownColumns: string[];
  missingColumns: string[];
  newBatches: string[];
};
