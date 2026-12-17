/**
 * `pnpm i18n:export` — writes docs/i18n-review.csv for the Marathi reviewer
 * (Phase 2 §G1.6). See docs/i18n-review.md for what the reviewer does with it.
 */
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {buildReviewCsv, flattenMessages, type MessageTree} from '../lib/i18n/review';

const root = resolve(__dirname, '..');
const out = resolve(root, process.argv[2] ?? 'docs/i18n-review.csv');

const en = JSON.parse(readFileSync(resolve(root, 'messages/en.json'), 'utf8')) as MessageTree;
const mr = JSON.parse(readFileSync(resolve(root, 'messages/mr.json'), 'utf8')) as MessageTree;

mkdirSync(dirname(out), {recursive: true});
writeFileSync(out, buildReviewCsv(en, mr), 'utf8');

process.stdout.write(
  `Wrote ${flattenMessages(en).length} strings to ${out}\n` +
    'Send it to the reviewer; bring it back with `pnpm i18n:import <file>`.\n',
);
