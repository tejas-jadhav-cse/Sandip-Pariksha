/* eslint-disable no-console -- the whole point of a load test is its report */
/**
 * The live-exam load test on one machine (spec §16, M9; Phase 2 §G5).
 *
 * Since G5 the test is three tools in scripts/load (D-136): `fixture.mjs`
 * makes and removes the accounts and the exam where the database is,
 * `live-exam.mjs` drives the students over HTTP from anywhere, and
 * `server-stats.sh` samples the server. This file runs the first two
 * together for a developer's machine, where the database is local:
 *
 *   node tests/load/live-exam.mjs                 # 100 students, 2 minutes
 *   VUS=350 MINUTES=10 node tests/load/live-exam.mjs
 *
 * LOAD_APP_URL (default http://127.0.0.1:3000) and LOAD_RT_URL pick the
 * servers. It removes everything it made afterwards, including on Ctrl-C.
 * Against the real server, follow docs/runbook/load-test.md instead.
 */

import {spawn} from 'node:child_process';
import {dirname, join} from 'node:path';
import process from 'node:process';
import {fileURLToPath} from 'node:url';
import {cleanup, setup} from '../../scripts/load/fixture.mjs';

const VUS = Number(process.env.VUS ?? 100);
const MINUTES = Number(process.env.MINUTES ?? 2);
const APP_URL = process.env.LOAD_APP_URL ?? 'http://127.0.0.1:3000';
const here = dirname(fileURLToPath(import.meta.url));

let finished = false;
async function tidy() {
  if (finished) return;
  finished = true;
  console.log('Cleaning up…');
  const removed = await cleanup();
  console.log(`  removed ${removed.users} accounts, ${removed.exams} exam, ${removed.batches} batch`);
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => void tidy().finally(() => process.exit(130)));
}

console.log(`Setting up ${VUS} students…`);
const made = await setup({students: VUS, stream: process.env.LOAD_STREAM ?? 'SCI', minutes: Math.max(30, MINUTES + 30)});

const generatorArgs = [
  join(here, '../../scripts/load/live-exam.mjs'),
  '--url', APP_URL,
  '--students', String(VUS),
  '--minutes', String(MINUTES),
  // M9's cadence by default; the real-server runbook uses 5 s.
  '--save-every', process.env.SAVE_EVERY_S ?? '10',
  '--ramp', process.env.RAMP_S ?? '20',
];
if (process.env.LOAD_RT_URL) generatorArgs.push('--rt-url', process.env.LOAD_RT_URL);
if (process.env.LOAD_OUT) generatorArgs.push('--out', process.env.LOAD_OUT);

const code = await new Promise((resolve) => {
  const child = spawn(process.execPath, generatorArgs, {
    stdio: 'inherit',
    env: {
      ...process.env,
      LOAD_PASSWORD: made.studentPassword,
      LOAD_FACULTY_PASSWORD: made.facultyPassword,
    },
  });
  child.on('exit', (exit) => resolve(exit ?? 1));
});

await tidy();
process.exit(code);
