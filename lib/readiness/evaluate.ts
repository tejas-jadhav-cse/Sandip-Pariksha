import type {CoverageCell} from '../engine/paper';

/**
 * Launch readiness: what the facts say (Phase 2 §G6, DECISIONS.md D-139).
 *
 * Pure. `gather.ts` reads the database into `ReadinessFacts`; this decides
 * each check's colour and the lines under it; the page translates the keys.
 * Kept apart so every threshold in the brief's table is a unit test.
 */

export type Level = 'green' | 'amber' | 'red';

export const CHECK_KEYS = [
  'structure',
  'roadmaps',
  'questions',
  'papers',
  'students',
  'faculty',
  'rehearsal',
  'backups',
  'loadTest',
] as const;
export type CheckKey = (typeof CHECK_KEYS)[number];

/** A line under a check: a message key in `readiness.detail`, its values, and its colour. */
export interface Detail {
  level: Level;
  key: string;
  values?: Record<string, string | number>;
}

export interface CheckResult {
  key: CheckKey;
  level: Level;
  details: Detail[];
}

export interface SubjectFacts {
  subjectId: string;
  subjectName: string;
  chapters: {id: string; code: string; number: number; name: string}[];
  hasBlueprint: boolean;
  /** The complete-syllabus roadmap's status, or null when none was uploaded. */
  completeRoadmap: string | null;
  /** chapterId → roadmap status; absent = none uploaded. */
  chapterRoadmaps: Record<string, string>;
  /** Null without a blueprint. */
  coverage: CoverageCell[] | null;
}

export interface CourseFacts {
  courseId: string;
  /** "12th Science" */
  label: string;
  subjects: SubjectFacts[];
  papers: {modelPublished: number; pyqPublished: number; pyqUnpublished: number};
  divisions: {division: string; students: number; ready: number}[];
}

export interface ReadinessFacts {
  /** Courses of live classes only. */
  courses: CourseFacts[];
  activeFaculty: number;
  superAdmins: {total: number; withTotp: number};
  rehearsals: {completed: number; lastAt: string | null};
  backup: {ok: boolean; state: string; ageHours: number | null; verifyOk: boolean | null; verifyAt: string | null};
  loadTest: {passed: boolean; at: string; note: string; by: string} | null;
}

export const PAPERS_NEEDED = 3;

const RANK: Record<Level, number> = {green: 0, amber: 1, red: 2};
export function worst(levels: readonly Level[]): Level {
  return levels.reduce<Level>((a, b) => (RANK[b] > RANK[a] ? b : a), 'green');
}

function result(key: CheckKey, details: Detail[], fallback: Level = 'green'): CheckResult {
  return {key, level: details.length ? worst(details.map((d) => d.level)) : fallback, details};
}

const live = (status: string | null | undefined) => status === 'LIVE';

// --- The checks --------------------------------------------------------------

export function structureCheck(facts: ReadinessFacts): CheckResult {
  if (facts.courses.length === 0) return result('structure', [{level: 'red', key: 'noLiveCourse'}]);
  const details: Detail[] = [];
  for (const course of facts.courses) {
    if (course.subjects.length === 0) {
      details.push({level: 'red', key: 'courseNoSubject', values: {course: course.label}});
      continue;
    }
    for (const subject of course.subjects) {
      const where = {course: course.label, subject: subject.subjectName};
      if (subject.chapters.length === 0) details.push({level: 'red', key: 'subjectNoChapters', values: where});
      else if (!subject.hasBlueprint) details.push({level: 'red', key: 'subjectNoBlueprint', values: where});
      else details.push({level: 'green', key: 'subjectReady', values: {...where, chapters: subject.chapters.length}});
    }
  }
  return result('structure', details);
}

export function roadmapsCheck(facts: ReadinessFacts): CheckResult {
  const details: Detail[] = [];
  for (const course of facts.courses) {
    for (const subject of course.subjects) {
      const total = subject.chapters.length;
      const liveChapters = subject.chapters.filter((c) => live(subject.chapterRoadmaps[c.id])).length;
      const complete = live(subject.completeRoadmap);
      const values = {course: course.label, subject: subject.subjectName, live: liveChapters, total};
      if (complete && liveChapters === total && total > 0) {
        details.push({level: 'green', key: 'roadmapsAll', values});
        continue;
      }
      const missing = subject.chapters
        .filter((c) => !live(subject.chapterRoadmaps[c.id]))
        .map((c) => c.number)
        .join(', ');
      details.push({
        level: !complete && liveChapters === 0 ? 'red' : 'amber',
        key: complete ? 'roadmapsChaptersMissing' : 'roadmapsCompleteMissing',
        values: {...values, missing: missing || '—'},
      });
    }
  }
  return result('roadmaps', details, facts.courses.length ? 'green' : 'red');
}

/** Cells short of three papers, and the worst level the bank reaches. */
export function coverageLevel(coverage: readonly CoverageCell[]): {level: Level; short: number; oneShort: number} {
  const short = coverage.filter((cell) => cell.have < cell.need).length;
  const oneShort = coverage.filter((cell) => cell.have < cell.perPaper).length;
  return {level: short === 0 ? 'green' : oneShort === 0 ? 'amber' : 'red', short, oneShort};
}

export function questionsCheck(facts: ReadinessFacts): CheckResult {
  const details: Detail[] = [];
  for (const course of facts.courses) {
    for (const subject of course.subjects) {
      const where = {course: course.label, subject: subject.subjectName};
      if (!subject.coverage) {
        details.push({level: 'red', key: 'questionsNoBlueprint', values: where});
        continue;
      }
      const {level, short, oneShort} = coverageLevel(subject.coverage);
      const missing = subject.coverage.reduce((sum, cell) => sum + Math.max(0, cell.need - cell.have), 0);
      details.push({
        level,
        key: level === 'green' ? 'questionsReady' : level === 'amber' ? 'questionsOnePaper' : 'questionsShort',
        values: {...where, cells: short, onePaperCells: oneShort, missing, papers: PAPERS_NEEDED},
      });
    }
  }
  return result('questions', details, facts.courses.length ? 'green' : 'red');
}

export function papersCheck(facts: ReadinessFacts): CheckResult {
  const details: Detail[] = facts.courses.map((course) => {
    const {modelPublished, pyqPublished, pyqUnpublished} = course.papers;
    const values = {course: course.label, model: modelPublished, pyq: pyqPublished, drafts: pyqUnpublished};
    if (modelPublished === 0) return {level: 'red', key: 'papersNoModel', values};
    if (pyqUnpublished > 0) return {level: 'amber', key: 'papersPyqDrafts', values};
    if (pyqPublished === 0) return {level: 'amber', key: 'papersNoPyq', values};
    return {level: 'green', key: 'papersReady', values};
  });
  return result('papers', details, 'red');
}

export function studentsCheck(facts: ReadinessFacts): CheckResult {
  const details: Detail[] = [];
  for (const course of facts.courses) {
    const students = course.divisions.reduce((sum, d) => sum + d.students, 0);
    if (students === 0) {
      details.push({level: 'red', key: 'studentsNone', values: {course: course.label}});
      continue;
    }
    for (const division of course.divisions) {
      const values = {course: course.label, division: division.division, students: division.students, ready: division.ready};
      details.push({
        level: division.ready >= division.students ? 'green' : 'amber',
        key: division.ready >= division.students ? 'studentsReady' : 'studentsSlipsMissing',
        values,
      });
    }
  }
  return result('students', details, 'red');
}

export function facultyCheck(facts: ReadinessFacts): CheckResult {
  const subjects = facts.courses.reduce((sum, c) => sum + c.subjects.length, 0);
  const {total, withTotp} = facts.superAdmins;
  return result('faculty', [
    facts.activeFaculty > 0
      ? {level: 'green', key: 'facultyCount', values: {faculty: facts.activeFaculty, subjects}}
      : {level: 'red', key: 'facultyNone', values: {subjects}},
    total > 0 && withTotp === total
      ? {level: 'green', key: 'totpAll', values: {total}}
      : {level: 'red', key: 'totpMissing', values: {total, missing: total - withTotp}},
  ]);
}

export function rehearsalCheck(facts: ReadinessFacts): CheckResult {
  const {completed, lastAt} = facts.rehearsals;
  return result('rehearsal', [
    completed > 0
      ? {level: 'green', key: 'rehearsalDone', values: {count: completed, at: lastAt ?? ''}}
      : {level: 'red', key: 'rehearsalNone'},
  ]);
}

export function backupsCheck(facts: ReadinessFacts): CheckResult {
  const {ok, state, ageHours, verifyOk, verifyAt} = facts.backup;
  return result('backups', [
    ok
      ? {level: 'green', key: 'backupFresh', values: {hours: Math.round(ageHours ?? 0)}}
      : {level: 'red', key: 'backupNotOk', values: {state}},
    verifyOk
      ? {level: 'green', key: 'verifyPassed', values: {at: verifyAt ?? ''}}
      : {level: 'amber', key: verifyOk === false ? 'verifyFailed' : 'verifyNever'},
  ]);
}

export function loadTestCheck(facts: ReadinessFacts): CheckResult {
  const record = facts.loadTest;
  if (!record) return result('loadTest', [{level: 'red', key: 'loadTestNone'}]);
  return result('loadTest', [
    {
      level: record.passed ? 'green' : 'amber',
      key: record.passed ? 'loadTestPassed' : 'loadTestFailed',
      values: {at: record.at, by: record.by, note: record.note || '—'},
    },
  ]);
}

export function evaluate(facts: ReadinessFacts): {level: Level; checks: CheckResult[]} {
  const checks = [
    structureCheck(facts),
    roadmapsCheck(facts),
    questionsCheck(facts),
    papersCheck(facts),
    studentsCheck(facts),
    facultyCheck(facts),
    rehearsalCheck(facts),
    backupsCheck(facts),
    loadTestCheck(facts),
  ];
  return {level: worst(checks.map((check) => check.level)), checks};
}
