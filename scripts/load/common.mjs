/* eslint-disable no-console -- load tools report on the console */
/**
 * Shared by the load tools (Phase 2 §G5, DECISIONS.md D-136).
 *
 * The generators drive the app the way a browser does — the sign-in form, the
 * pages, the save API, the Socket.IO server — over plain HTTP, so they run
 * from any PC with Node and this repository, with no database access. Only
 * `fixture.mjs` touches the database, and it runs on the server.
 */

import process from 'node:process';

export const SESSION_COOKIE = 'sujc_session';
export const PRN_PREFIX = 'LOADVU';
export const FACULTY_LOGIN = 'LOADFAC-01';
export const BATCH_NAME = 'Load test batch';
// A valid code (lib/live/code-format.ts) that no generator will ever issue in practice.
export const EXAM_CODE = 'qqq-test-run';

export const say = (...parts) => console.log(...parts);

export function prnFor(index) {
  return `${PRN_PREFIX}${String(index).padStart(4, '0')}`;
}

/** `--name value` and `--flag` from argv, with defaults. */
export function args(defaults) {
  const out = {...defaults};
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      (out._ ??= []).push(token);
      continue;
    }
    const name = token.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[name] = true;
    else {
      out[name] = next;
      i += 1;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------

export function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

export const ms = (value) => `${Math.round(value)} ms`;

export function summary(values) {
  return `p50 ${ms(percentile(values, 50))} · p95 ${ms(percentile(values, 95))} · p99 ${ms(
    percentile(values, 99),
  )} · max ${ms(values.length ? Math.max(...values) : 0)} (n=${values.length})`;
}

/** A counter of failure reasons: `count(map, '503')`. */
export function count(map, key) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

export const reasons = (map) => [...map].map(([key, n]) => `${key}×${n}`).join(', ');

export const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/**
 * Runs `task(item, index)` over `items`, at most `limit` at once — a class
 * signing in does not all press Enter in the same millisecond, and Node's
 * HTTP agent would queue them anyway.
 */
export async function pool(items, limit, task) {
  let next = 0;
  const workers = Array.from({length: Math.min(limit, items.length)}, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      await task(items[index], index);
    }
  });
  await Promise.all(workers);
}

// ---------------------------------------------------------------------------
// A browser, minus the rendering
// ---------------------------------------------------------------------------

/** A cookie jar per student. */
export class Browser {
  constructor(base) {
    this.base = base.replace(/\/$/, '');
    this.origin = new URL(this.base).origin;
    this.cookies = new Map();
  }

  cookieHeader() {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  remember(response) {
    const lines = response.headers.getSetCookie?.() ?? [];
    for (const line of lines) {
      const [pair] = line.split(';');
      const eq = pair.indexOf('=');
      if (eq < 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (/max-age=0|expires=thu, 01 jan 1970/i.test(line) || value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  get session() {
    return this.cookies.get(SESSION_COOKIE) ?? null;
  }

  async request(path, init = {}) {
    const url = path.startsWith('http') ? path : `${this.base}${path}`;
    const response = await fetch(url, {
      redirect: 'manual',
      ...init,
      headers: {
        'user-agent': 'sujc-load-test',
        ...(this.cookies.size ? {cookie: this.cookieHeader()} : {}),
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(init.timeoutMs ?? 60_000),
    });
    this.remember(response);
    return response;
  }

  /** GET a page and its HTML; follows same-site redirects like a browser. */
  async page(path, hops = 5) {
    let current = path.startsWith('http') ? path : `${this.base}${path}`;
    let response = await this.request(current);
    while (hops > 0 && response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.arrayBuffer();
      if (!location) break;
      current = new URL(location, current).href;
      response = await this.request(current);
      hops -= 1;
    }
    const html = await response.text();
    return {status: response.status, html, url: current};
  }

  /**
   * Submits the page's server-action form without JavaScript — exactly what
   * a browser does before hydration: the hidden `$ACTION_…` fields plus ours,
   * as multipart, to the page's own URL. Answers the redirect, unfollowed.
   */
  async submit(path, html, fields) {
    const form = new FormData();
    for (const [name, value] of actionFields(html)) form.append(name, value);
    for (const [name, value] of Object.entries(fields)) form.append(name, value);
    const response = await this.request(path, {
      method: 'POST',
      body: form,
      headers: {origin: this.origin, accept: 'text/html'},
    });
    await response.arrayBuffer();
    return response;
  }

  /** JSON POST the way the exam screen makes it. */
  async postJson(path, body) {
    const response = await this.request(path, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: {'content-type': 'application/json', origin: this.origin},
    });
    await response.arrayBuffer();
    return response;
  }
}

const ENTITIES = {'&quot;': '"', '&amp;': '&', '&#x27;': "'", '&#39;': "'", '&lt;': '<', '&gt;': '>'};
const decode = (value) => value.replace(/&(quot|amp|#x27|#39|lt|gt);/g, (m) => ENTITIES[m]);

/** The hidden fields Next renders for a server-action form. */
export function actionFields(html) {
  const out = [];
  for (const match of html.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
    const tag = match[0];
    const name = /name="([^"]*)"/.exec(tag)?.[1];
    if (!name || !name.startsWith('$ACTION')) continue;
    out.push([decode(name), decode(/value="([^"]*)"/.exec(tag)?.[1] ?? '')]);
  }
  return out;
}

/** Signs a student or teacher in through the real form (Argon2id and all). */
export async function signIn(browser, loginId, password) {
  const login = await browser.page('/login');
  if (login.status !== 200) return {ok: false, reason: `login page ${login.status}`};
  const started = Date.now();
  const response = await browser.submit('/login', login.html, {loginId, password});
  const took = Date.now() - started;
  if (!browser.session) return {ok: false, reason: `sign-in ${response.status}`, took};
  return {ok: true, took};
}

/** Every `src`/`href` on a page that matches `pattern`, as absolute URLs. */
export function resources(html, base, pattern) {
  const found = new Set();
  for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const value = decode(match[1]);
    if (!pattern.test(value)) continue;
    try {
      found.add(new URL(value, base).href);
    } catch {
      // not a URL
    }
  }
  return [...found];
}

/** The realtime origin: the same host behind Caddy, port 4000 on loopback. */
export function realtimeUrl(appUrl, override) {
  if (override) return override;
  const url = new URL(appUrl);
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    url.port = process.env.REALTIME_PORT ?? '4000';
  }
  return url.origin;
}
