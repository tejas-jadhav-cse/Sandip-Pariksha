/* eslint-disable no-console -- the whole point of a load check is its report */

/**
 * The before-every-exam staging check (spec §19, README "Running a live
 * exam").
 *
 * A thin wrapper over `live-exam.mjs` that points it at a given URL with a
 * given class size, so the command in the checklist is one line and nobody
 * has to remember four environment variables at eight in the morning.
 *
 *   node tests/load/staging-check.mjs                       # 350 students, 10 min, localhost
 *   node tests/load/staging-check.mjs https://staging.example.edu
 *   node tests/load/staging-check.mjs https://staging.example.edu 120 5
 *
 * Arguments: <url> <students=350> <minutes=10>
 *
 * The realtime server is reached at the same host unless LOAD_RT_URL says
 * otherwise — behind Caddy that is the same origin, which is the whole point
 * of the `/rt` route.
 *
 * It exits non-zero when a budget fails, so it can gate a deploy.
 */

import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import process from 'node:process';

const [url = 'http://127.0.0.1:3000', students = '350', minutes = '10'] = process.argv.slice(2);

const here = dirname(fileURLToPath(import.meta.url));

const env = {
  ...process.env,
  LOAD_APP_URL: url,
  // Behind Caddy the realtime server is the same origin — that is what the
  // `/rt` route is for. On a developer's machine it is a separate process on
  // 4000, so loopback gets that default rather than a confusing refusal.
  LOAD_RT_URL: process.env.LOAD_RT_URL ?? (isLoopback(url) ? localRealtime(url) : url),
  VUS: String(students),
  MINUTES: String(minutes),
};

console.log(`Staging check · ${students} students · ${minutes} min`);
console.log(`  web      ${env.LOAD_APP_URL}`);
console.log(`  realtime ${env.LOAD_RT_URL}`);
console.log('');
console.log('Budgets (spec §16): save p95 < 500 ms · start broadcast < 2 s · zero failed saves');
console.log('Run this against a PRODUCTION BUILD. On `pnpm dev` the save p95 is');
console.log('roughly twenty times higher and the result means nothing (DECISIONS D-66).');
console.log('');

function isLoopback(value) {
  try {
    const host = new URL(value).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch {
    return false;
  }
}

function localRealtime(value) {
  const parsed = new URL(value);
  parsed.port = process.env.REALTIME_PORT ?? '4000';
  return parsed.origin;
}

const child = spawn(process.execPath, [join(here, 'live-exam.mjs')], {
  env,
  stdio: 'inherit',
});

child.on('exit', (code) => process.exit(code ?? 1));
