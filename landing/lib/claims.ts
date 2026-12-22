import {readFileSync} from 'node:fs';
import path from 'node:path';

/**
 * Numbers the landing page may state (D-167, honesty rules).
 *
 * "Tested with N students" appears only when the load-test report
 * (docs/runbook/load-test-report.md, Phase 2 G5) records the 350-student live
 * exam as passed: its "Submitted" row has a result like `350/350` and its
 * "Pass?" cell says yes. A blank report — the state it ships in — gives null,
 * and the line is left out.
 */
export function testedStudentsFromReport(markdown: string): number | null {
  const section = markdown.split(/^## /m).find((part) => /^1\.\s*Live exam/i.test(part));
  if (!section) return null;
  const row = section.split('\n').find((line) => /^\|\s*Submitted\s*\|/i.test(line));
  if (!row) return null;
  const cells = row.split('|').map((cell) => cell.trim());
  // ['', 'Submitted', budget, result, pass, '']
  const result = cells[3] ?? '';
  const pass = cells[4] ?? '';
  if (!/^(yes|pass|passed|✓|✅)$/i.test(pass)) return null;
  const match = /^(\d+)\s*\/\s*(\d+)$/.exec(result);
  if (!match) return null;
  const done = Number(match[1]);
  const planned = Number(match[2]);
  return done > 0 && done === planned ? done : null;
}

/** Read at build/revalidate time; any trouble reading it means no claim. */
export function readTestedStudents(): number | null {
  const candidates = [
    path.join(process.cwd(), 'docs/runbook/load-test-report.md'),
    path.join(process.cwd(), '../docs/runbook/load-test-report.md'),
  ];
  for (const file of candidates) {
    try {
      return testedStudentsFromReport(readFileSync(file, 'utf8'));
    } catch {
      // Try the next place.
    }
  }
  return null;
}
