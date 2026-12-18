import {describe, expect, it} from 'vitest';
import {type Blueprint, SECTION_CODES, questionsForCell} from '../../lib/engine/blueprint';
import {type BankQuestion, bankCoverage, generateFullMock} from '../../lib/engine/paper';
import {mulberry32} from '../../lib/engine/random';
import {
  type ReadinessFacts,
  type SubjectFacts,
  backupsCheck,
  coverageLevel,
  evaluate,
  facultyCheck,
  loadTestCheck,
  papersCheck,
  questionsCheck,
  rehearsalCheck,
  roadmapsCheck,
  structureCheck,
  studentsCheck,
} from '../../lib/readiness/evaluate';
import {COMMERCE_BLUEPRINT, SCIENCE_BLUEPRINT} from '../../prisma/seed/blueprints';

/**
 * Launch readiness (Phase 2 §G6, D-139): the thresholds in the brief's table,
 * and the question-bank arithmetic it rests on.
 */

/** A bank holding `copies` papers' worth of every cell, by the generator's own count. */
function bankFor(blueprint: Blueprint, copies: number): BankQuestion[] {
  const bank: BankQuestion[] = [];
  for (const section of blueprint.sections) {
    for (const chapterCode of Object.keys(blueprint.matrix)) {
      const marks =
        (blueprint.matrix[chapterCode]?.[section.code] ?? 0) +
        (blueprint.optionalMatrix[chapterCode]?.[section.code] ?? 0);
      const need = questionsForCell(section, marks) * copies;
      for (let i = 0; i < need; i += 1) {
        bank.push({
          id: `${chapterCode}|${section.code}|${i}`,
          chapterCode,
          conceptId: 'c',
          type: section.type,
          codeLanguage: section.code === 'Q8A' || section.code === 'Q8B' ? section.language : null,
          marks: section.code === 'Q6' ? 1 : section.marksEach,
          seenCount: 0,
        });
      }
    }
  }
  return bank;
}

describe('bank coverage', () => {
  for (const [name, blueprint] of [
    ['Science', SCIENCE_BLUEPRINT],
    ['Commerce', COMMERCE_BLUEPRINT],
  ] as const) {
    it(`${name}: three papers' worth is exactly enough, and agrees with the generator`, () => {
      const cells = bankCoverage(blueprint, bankFor(blueprint, 3));
      expect(cells.length).toBeGreaterThan(0);
      expect(cells.every((cell) => cell.have >= cell.need)).toBe(true);
      expect(coverageLevel(cells).level).toBe('green');
      expect(generateFullMock(blueprint, bankFor(blueprint, 1), mulberry32(1)).ok).toBe(true);
    });

    it(`${name}: one paper's worth is amber, nothing is red`, () => {
      expect(coverageLevel(bankCoverage(blueprint, bankFor(blueprint, 1))).level).toBe('amber');
      expect(coverageLevel(bankCoverage(blueprint, [])).level).toBe('red');
    });
  }

  it('needs three times what one paper takes, per cell', () => {
    const cells = bankCoverage(SCIENCE_BLUEPRINT, []);
    for (const cell of cells) expect(cell.need).toBe(cell.perPaper * 3);
    expect(new Set(cells.map((cell) => cell.section)).size).toBe(SECTION_CODES.length);
  });

  it('shares one pool between cells that draw on it (Commerce Q8A and Q8B are both HTML)', () => {
    const ch1 = Object.keys(COMMERCE_BLUEPRINT.matrix).find(
      (code) => (COMMERCE_BLUEPRINT.matrix[code]?.Q8A ?? 0) > 0 && (COMMERCE_BLUEPRINT.matrix[code]?.Q8B ?? 0) > 0,
    )!;
    const full = bankFor(COMMERCE_BLUEPRINT, 3);
    // Keep only as many HTML code questions as Q8A alone needs for three papers.
    const q8a = bankCoverage(COMMERCE_BLUEPRINT, full).find((c) => c.chapterCode === ch1 && c.section === 'Q8A')!;
    let html = 0;
    const trimmed = full.filter((q) => {
      if (q.chapterCode !== ch1 || q.type !== 'CODE') return true;
      html += 1;
      return html <= q8a.need;
    });
    // One paper at a time across both cells: the pool covers both for one
    // paper, then runs out before either has three.
    const cells = bankCoverage(COMMERCE_BLUEPRINT, trimmed);
    const a8 = cells.find((c) => c.chapterCode === ch1 && c.section === 'Q8A')!;
    const b8 = cells.find((c) => c.chapterCode === ch1 && c.section === 'Q8B')!;
    expect(a8.have + b8.have).toBe(q8a.need);
    expect(a8.have).toBeGreaterThanOrEqual(a8.perPaper);
    expect(b8.have).toBeGreaterThanOrEqual(b8.perPaper);
    expect(a8.have).toBeLessThan(a8.need);
    expect(coverageLevel([a8, b8]).level).toBe('amber');
  });
});

// --- The checks -----------------------------------------------------------------

function subject(overrides: Partial<SubjectFacts> = {}): SubjectFacts {
  return {
    subjectId: 's1',
    subjectName: 'Information Technology',
    chapters: [
      {id: 'c1', code: 'SCI-1', number: 1, name: 'One'},
      {id: 'c2', code: 'SCI-2', number: 2, name: 'Two'},
    ],
    hasBlueprint: true,
    completeRoadmap: 'LIVE',
    chapterRoadmaps: {c1: 'LIVE', c2: 'LIVE'},
    coverage: [{chapterCode: 'SCI-1', section: 'Q1', perPaper: 2, need: 6, have: 6}],
    ...overrides,
  };
}

function facts(overrides: Partial<ReadinessFacts> = {}): ReadinessFacts {
  return {
    courses: [
      {
        courseId: 'sci',
        label: '12th Science',
        subjects: [subject()],
        papers: {modelPublished: 1, pyqPublished: 2, pyqUnpublished: 0},
        divisions: [{division: 'A', students: 40, ready: 40}],
      },
    ],
    activeFaculty: 2,
    superAdmins: {total: 1, withTotp: 1},
    rehearsals: {completed: 1, lastAt: '2026-12-15T05:00:00.000Z'},
    backup: {ok: true, state: 'ok', ageHours: 3, verifyOk: true, verifyAt: '2026-12-17T05:00:00.000Z'},
    loadTest: {passed: true, at: '2026-12-16', note: 'p95 140 ms', by: 'admin'},
    ...overrides,
  };
}

const withCourse = (patch: Partial<ReadinessFacts['courses'][number]>) =>
  facts({courses: [{...facts().courses[0]!, ...patch}]});

describe('the checklist', () => {
  it('is all green when everything is in place', () => {
    const result = evaluate(facts());
    expect(result.level).toBe('green');
    expect(result.checks.map((c) => c.level)).toEqual(Array(9).fill('green'));
  });

  it('structure: red without a live course, a subject, chapters or a blueprint', () => {
    expect(structureCheck(facts({courses: []})).level).toBe('red');
    expect(structureCheck(withCourse({subjects: []})).level).toBe('red');
    expect(structureCheck(withCourse({subjects: [subject({chapters: []})]})).level).toBe('red');
    expect(structureCheck(withCourse({subjects: [subject({hasBlueprint: false})]})).level).toBe('red');
  });

  it('roadmaps: amber when some are live, red when none are', () => {
    expect(roadmapsCheck(withCourse({subjects: [subject({chapterRoadmaps: {c1: 'LIVE'}})]})).level).toBe('amber');
    expect(roadmapsCheck(withCourse({subjects: [subject({completeRoadmap: 'FAILED'})]})).level).toBe('amber');
    const none = roadmapsCheck(withCourse({subjects: [subject({completeRoadmap: null, chapterRoadmaps: {c2: 'PROCESSING'}})]}));
    expect(none.level).toBe('red');
    expect(none.details[0]!.values!.missing).toBe('1, 2');
  });

  it('question bank: amber for one paper, red below it, red without a blueprint', () => {
    const one = [{chapterCode: 'SCI-1', section: 'Q1' as const, perPaper: 2, need: 6, have: 2}];
    const none = [{chapterCode: 'SCI-1', section: 'Q1' as const, perPaper: 2, need: 6, have: 1}];
    expect(questionsCheck(withCourse({subjects: [subject({coverage: one})]})).level).toBe('amber');
    expect(questionsCheck(withCourse({subjects: [subject({coverage: none})]})).level).toBe('red');
    expect(questionsCheck(withCourse({subjects: [subject({coverage: null})]})).level).toBe('red');
  });

  it('papers: red without a model paper, amber with PYQs unpublished or none', () => {
    expect(papersCheck(withCourse({papers: {modelPublished: 0, pyqPublished: 3, pyqUnpublished: 0}})).level).toBe('red');
    expect(papersCheck(withCourse({papers: {modelPublished: 1, pyqPublished: 2, pyqUnpublished: 1}})).level).toBe('amber');
    expect(papersCheck(withCourse({papers: {modelPublished: 1, pyqPublished: 0, pyqUnpublished: 0}})).level).toBe('amber');
  });

  it('students: red with none imported, amber while slips are missing', () => {
    expect(studentsCheck(withCourse({divisions: []})).level).toBe('red');
    const partial = studentsCheck(withCourse({divisions: [{division: 'A', students: 40, ready: 31}]}));
    expect(partial.level).toBe('amber');
    expect(partial.details[0]!.values).toMatchObject({ready: 31, students: 40});
  });

  it('faculty: red with no teacher, or a super admin without an authenticator', () => {
    expect(facultyCheck(facts({activeFaculty: 0})).level).toBe('red');
    expect(facultyCheck(facts({superAdmins: {total: 2, withTotp: 1}})).level).toBe('red');
  });

  it('rehearsal: red until a live exam has been completed', () => {
    expect(rehearsalCheck(facts({rehearsals: {completed: 0, lastAt: null}})).level).toBe('red');
  });

  it('backups: red when stale or failing, amber until a restore is verified', () => {
    const base = facts().backup;
    expect(backupsCheck(facts({backup: {...base, ok: false, state: 'stale'}})).level).toBe('red');
    expect(backupsCheck(facts({backup: {...base, verifyOk: null}})).level).toBe('amber');
    expect(backupsCheck(facts({backup: {...base, verifyOk: false}})).level).toBe('amber');
  });

  it('load test: red until recorded, amber when it did not pass', () => {
    expect(loadTestCheck(facts({loadTest: null})).level).toBe('red');
    expect(loadTestCheck(facts({loadTest: {passed: false, at: '2026-12-16', note: '', by: 'a'}})).level).toBe('amber');
  });

  it('the page is as bad as its worst check', () => {
    expect(evaluate(facts({loadTest: null})).level).toBe('red');
    expect(evaluate(facts({backup: {...facts().backup, verifyOk: null}})).level).toBe('amber');
  });
});
