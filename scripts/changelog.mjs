/* eslint-disable no-console -- a release script reports what it wrote */
/**
 * CHANGELOG.md from the commit history, grouped (Phase 2 §G8, D-141).
 *
 *   pnpm changelog                       every commit up to HEAD
 *   pnpm changelog -- --pending "G8: …"  plus the commit about to be made
 *
 * Commits are grouped by what their subject says they belong to: the Phase 1
 * milestones (M0–M10), the roadmaps (R*, H*, M10A), the student experience
 * v2, the faculty and structure work, the Astryx design pass, Phase 2 (G1–G8)
 * and everything else. Within a group, oldest first. Rerun it for each
 * release; the file is generated, not edited.
 */
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import process from 'node:process';

const VERSION = 'v1.0.0';

const GROUPS = [
  {title: 'Phase 2 — going live (G1–G8)', test: /^G\d/},
  {title: 'Phase 1 — the platform (M0–M10)', test: /^(M\d+\b|M\d+:|fix\(M\d|test\(M\d|chore\(M\d)/},
  {title: 'Roadmaps (M10A)', test: /^(M10A|R\d|H\d|roadmaps?\b|Roadmaps?\b)/},
  {title: 'Student experience v2', test: /^(v2|Student|home|practice|note)\b/i},
  {title: 'Faculty, structure, papers and checking', test: /^(Faculty|Structure|Papers?|checking|Integrity|live|Remove)\b/i},
  {title: 'Design: Astryx page templates (D-137)', test: /^(UI|Polish|style|Page headings|design)\b/i},
];
const OTHER = 'Fixes, tests and housekeeping';

const log = execFileSync('git', ['log', '--reverse', '--format=%h%x09%ad%x09%s', '--date=short'], {encoding: 'utf8'})
  .trim()
  .split('\n')
  .map((line) => {
    const [hash, date, subject] = line.split('\t');
    return {hash, date, subject};
  })
  .filter((commit) => commit.subject && commit.subject !== 'Initial commit');

const at = process.argv.indexOf('--pending');
if (at >= 0 && process.argv[at + 1]) {
  log.push({hash: '(this release)', date: new Date().toISOString().slice(0, 10), subject: process.argv[at + 1]});
}

const grouped = new Map([...GROUPS.map((group) => [group.title, []]), [OTHER, []]]);
for (const commit of log) {
  const group = GROUPS.find((candidate) => candidate.test.test(commit.subject));
  grouped.get(group ? group.title : OTHER).push(commit);
}

const first = log[0]?.date ?? '';
const last = log.at(-1)?.date ?? '';
const lines = [
  '# Changelog',
  '',
  'Generated from the commit history by `pnpm changelog` (scripts/changelog.mjs).',
  'The reasons behind each change are in DECISIONS.md, by D-number.',
  '',
  `## ${VERSION} — ${last}`,
  '',
  `The first release for Sandip University Junior College: everything from the`,
  `first commit (${first}) to ${last}, ${log.length} commits.`,
  '',
  'Highlights: board-pattern question bank and paper engine (Q1–Q8, Science',
  'and Commerce blueprints); the board-style exam screen with anti-cheating;',
  'live exams for 300 students with a control room; Q7/Q8 checking; roadmaps',
  'from their own sandboxed origin; student and batch analytics; English and',
  'Marathi; Docker deployment on one VM with HTTPS, restic backups, health',
  'checks and alerts; load and failure testing; Launch readiness; pilot',
  'feedback; guides, the exam-day runbook and a privacy notice.',
  '',
];
for (const [title, commits] of grouped) {
  if (commits.length === 0) continue;
  lines.push(`### ${title}`, '');
  for (const commit of commits) lines.push(`- ${commit.subject} (${commit.hash}, ${commit.date})`);
  lines.push('');
}
writeFileSync('CHANGELOG.md', lines.join('\n'));
console.log(`CHANGELOG.md: ${log.length} commits in ${[...grouped.values()].filter((c) => c.length).length} groups`);
for (const [title, commits] of grouped) if (commits.length) console.log(`  ${String(commits.length).padStart(3)}  ${title}`);
