/**
 * What the structure screen receives (M10A §7.0).
 *
 * Plain data shaped on the server, as everywhere else: a client component
 * holding Prisma rows is one import away from shipping something it should
 * not.
 */

export interface ChapterRow {
  id: string;
  number: number;
  code: string;
  name: string;
  counts: {questions: number; roadmaps: number};
}

export interface SubjectRow {
  id: string;
  name: string;
  code: string | null;
  archived: boolean;
  hasBlueprint: boolean;
  chapters: ChapterRow[];
}

export interface CourseRow {
  id: string;
  code: string;
  name: string;
  students: number;
  subjects: SubjectRow[];
}

export interface ClassRow {
  id: string;
  name: string;
  number: number;
  comingSoon: boolean;
  courses: CourseRow[];
}

export interface StructureView {
  schools: {
    id: string;
    code: string;
    name: string;
    classes: ClassRow[];
  }[];
}

export type StructureLevelCode = 'class' | 'course' | 'subject' | 'chapter';

export type StructureAction =
  | {kind: 'addClass'; schoolId: string; name: string; number: number}
  | {kind: 'addCourse'; classId: string; name: string; code: string}
  | {kind: 'addSubject'; courseId: string; name: string; code?: string}
  | {kind: 'addChapter'; subjectId: string; number: number; name: string}
  | {kind: 'rename'; level: StructureLevelCode; id: string; name: string}
  | {kind: 'archive'; level: 'class' | 'subject'; id: string; archived: boolean}
  | {kind: 'delete'; level: StructureLevelCode; id: string};
