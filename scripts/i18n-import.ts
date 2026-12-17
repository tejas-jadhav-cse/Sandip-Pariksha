/**
 * `pnpm i18n:import [file] [--dry-run] [--force]` — brings the reviewer's
 * corrections back into messages/mr.json (Phase 2 §G1.6).
 *
 * Exits 1 if any correction was skipped, so a half-applied sheet is noticed.
 */
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {applyReview, parseReviewCsv, type MessageTree} from '../lib/i18n/review';

const root = resolve(__dirname, '..');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const force = args.includes('--force');
const file = resolve(root, args.find((a) => !a.startsWith('--')) ?? 'docs/i18n-review.csv');

const en = JSON.parse(readFileSync(resolve(root, 'messages/en.json'), 'utf8')) as MessageTree;
const mrPath = resolve(root, 'messages/mr.json');
const mr = JSON.parse(readFileSync(mrPath, 'utf8')) as MessageTree;

const {rows, errors} = parseReviewCsv(readFileSync(file, 'utf8'));
if (errors.length > 0) {
  process.stderr.write(`Could not read ${file}:\n${errors.map((e) => `  - ${e}`).join('\n')}\n`);
  process.exit(1);
}

const {mr: next, outcomes} = applyReview(en, mr, rows, {force});
const applied = outcomes.filter((o) => o.kind === 'applied');
const skipped = outcomes.filter((o) => o.kind === 'skipped');

for (const o of applied) process.stdout.write(`  applied  ${o.key}\n`);
for (const o of skipped) process.stdout.write(`  SKIPPED  ${o.key} — ${o.reason}\n`);

if (!dryRun && applied.length > 0) {
  writeFileSync(mrPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
}

process.stdout.write(
  `\n${applied.length} applied, ${skipped.length} skipped, ` +
    `${rows.length - applied.length - skipped.length} rows with nothing to change.` +
    `${dryRun ? ' (dry run — mr.json not written)' : ''}\n`,
);
process.exit(skipped.length > 0 ? 1 : 0);
