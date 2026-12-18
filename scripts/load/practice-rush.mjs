/**
 * The practice rush — Phase 2 §G5.1, DECISIONS.md D-136.
 *
 * The start of a period: N students sign in within a minute, open their
 * home page and Practice, start a practice session, and open a roadmap — the
 * roadmap viewer and the files it frames from the roadmap origin. Same
 * accounts as the live-exam test (`fixture.mjs setup`).
 *
 *   LOAD_PASSWORD=… node scripts/load/practice-rush.mjs --url https://lms.example.edu --students 300
 *
 * Options: --url (required) --students 300 --ramp 60 (seconds) --out rush.json
 *
 * Budgets: every page p95 under 2 s (spec §16 "page loads < 2 s"), and no
 * failed requests. Exits 0 only when both hold.
 */

import {writeFileSync} from 'node:fs';
import process from 'node:process';
import {Browser, args, count, percentile, prnFor, reasons, resources, say, signIn, sleep, summary} from './common.mjs';

const options = args({students: '300', ramp: '60'});
const APP_URL = options.url ?? process.env.LOAD_APP_URL;
const PASSWORD = process.env.LOAD_PASSWORD;
if (!APP_URL || !PASSWORD) {
  say('Needs --url, and LOAD_PASSWORD from `fixture.mjs setup`.');
  process.exit(2);
}
const STUDENTS = Number(options.students);
const RAMP_MS = Number(options.ramp) * 1000;

/** One latency list and failure counter per step. */
const steps = new Map();
function step(name) {
  if (!steps.has(name)) steps.set(name, {ms: [], failed: new Map()});
  return steps.get(name);
}

async function timed(name, run) {
  const entry = step(name);
  const at = Date.now();
  try {
    const result = await run();
    if (result.status >= 400) {
      count(entry.failed, String(result.status));
      return null;
    }
    entry.ms.push(Date.now() - at);
    return result;
  } catch (error) {
    count(entry.failed, error?.cause?.code ?? error?.name ?? 'error');
    return null;
  }
}

async function student(index) {
  const browser = new Browser(APP_URL);
  const login = step('sign-in');
  const signed = await signIn(browser, prnFor(index), PASSWORD).catch((error) => ({
    ok: false,
    reason: error?.cause?.code ?? error?.name ?? 'error',
  }));
  if (!signed.ok) return count(login.failed, signed.reason);
  login.ms.push(signed.took);

  await timed('home', () => browser.page('/s'));
  const practice = await timed('practice', () => browser.page('/s/practice'));

  // The first chapter the practice page offers, as a student would tap it.
  const session = practice?.html.match(/\/s\/practice\/session\?chapter=([^"&]+)/);
  if (session) {
    await timed('practice session', () => browser.page(`/s/practice/session?chapter=${session[1]}`));
  } else {
    count(step('practice session').failed, 'no chapter link');
  }

  const roadmaps = await timed('roadmaps', () => browser.page('/s/roadmap'));
  const viewer = roadmaps?.html.match(/href="(\/s\/roadmap\/[a-z0-9]{20,32})"/);
  if (!viewer) return count(step('roadmap viewer').failed, 'no roadmap link');
  const page = await timed('roadmap viewer', () => browser.page(viewer[1]));
  if (!page) return;

  // What the viewer frames: the roadmap's index.html on the roadmap origin
  // (/r/<asset>/<rev>/<ticket>/index.html), then what that page loads from
  // beside it — its tiles, images, scripts and styles — as a browser would.
  const frames = resources(page.html, page.url, /\/r\/[a-z0-9]+\/\d+\//);
  if (frames.length === 0) return count(step('roadmap index').failed, 'no frame on the page');
  const indexPage = await timed('roadmap index', async () => {
    const response = await browser.request(frames[0]);
    return {status: response.status, html: await response.text()};
  });
  if (!indexPage) return;
  const folder = frames[0].slice(0, frames[0].lastIndexOf('/') + 1);
  const tiles = resources(indexPage.html, frames[0], /^(?!https?:|data:|#|\/\/)/)
    .filter((url) => url.startsWith(folder) && url !== frames[0])
    .slice(0, 12);
  for (const tile of tiles) {
    await timed('roadmap tiles', async () => {
      const response = await browser.request(tile);
      await response.arrayBuffer();
      return {status: response.status};
    });
  }
}

async function main() {
  say(`Practice rush · ${STUDENTS} students within ${RAMP_MS / 1000} s · ${APP_URL}\n`);
  const begun = Date.now();
  await Promise.all(
    Array.from({length: STUDENTS}, async (_, index) => {
      await sleep((index / STUDENTS) * RAMP_MS);
      await student(index);
    }),
  );
  const seconds = (Date.now() - begun) / 1000;

  let failures = 0;
  let requests = 0;
  const budgets = [];
  say('─────────────────────────────────────────────────────────────');
  for (const [name, entry] of steps) {
    const failed = [...entry.failed.values()].reduce((a, b) => a + b, 0);
    failures += failed;
    requests += entry.ms.length + failed;
    say(`${name.padEnd(18)}${summary(entry.ms)}`);
    if (failed) say(`${''.padEnd(18)}failed ${failed} (${reasons(entry.failed)})`);
    if (name !== 'sign-in') budgets.push([`${name} p95 < 2 s`, percentile(entry.ms, 95) < 2000]);
  }
  budgets.push(['no failed requests', failures === 0]);
  say(`\n${requests} requests in ${seconds.toFixed(0)} s (${(requests / seconds).toFixed(1)}/s)\n`);
  for (const [name, ok] of budgets) say(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`);
  say('─────────────────────────────────────────────────────────────\n');

  if (options.out) {
    const out = {at: new Date().toISOString(), url: APP_URL, students: STUDENTS, seconds, steps: {}};
    for (const [name, entry] of steps) {
      out.steps[name] = {
        p50: percentile(entry.ms, 50),
        p95: percentile(entry.ms, 95),
        p99: percentile(entry.ms, 99),
        n: entry.ms.length,
        failed: Object.fromEntries(entry.failed),
      };
    }
    out.budgets = Object.fromEntries(budgets);
    writeFileSync(options.out, JSON.stringify(out, null, 2));
    say(`Written to ${options.out}`);
  }
  process.exitCode = budgets.every(([, ok]) => ok) ? 0 : 1;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => setTimeout(() => process.exit(process.exitCode ?? 0), 500));
