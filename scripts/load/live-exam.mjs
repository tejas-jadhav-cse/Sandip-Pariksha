/**
 * The live-exam load test — Phase 2 §G5.1, DECISIONS.md D-136 (extends M9's
 * tests/load/live-exam.mjs, D-65).
 *
 * Drives N simulated students through a whole live exam the way lab PCs do,
 * over HTTP and Socket.IO only, so it runs from any PC against any address:
 *
 *   1. sign in through the real form (Argon2id included), ramped;
 *   2. the code page → the instructions page and its "I have read" form →
 *      the lobby page → join the lobby over the socket;
 *   3. a teacher starts the exam; every screen is told at once;
 *   4. each student opens the exam page, rejoins on a fresh socket, autosaves
 *      every few seconds; about one in ten drops its socket once and
 *      reconnects;
 *   5. everyone submits; the teacher ends the exam.
 *
 * The accounts and the exam come from `fixture.mjs setup`, run on the server
 * first (docs/runbook/load-test.md). Usage:
 *
 *   LOAD_PASSWORD=… LOAD_FACULTY_PASSWORD=… \
 *     node scripts/load/live-exam.mjs --url https://lms.example.edu --students 350 --minutes 10
 *
 * Options: --url (required) --rt-url --students 350 --minutes 10
 *          --save-every 5 (seconds) --ramp 60 (seconds to sign everyone in)
 *          --reconnect 0.1 (share of students who drop once) --out results.json
 *
 * Exits 0 only when every budget passes: save p95 < 500 ms, start broadcast
 * p95 < 2 s, zero failed saves, every paper submitted.
 */

import {writeFileSync} from 'node:fs';
import process from 'node:process';
import {io} from 'socket.io-client';
import {
  Browser,
  EXAM_CODE,
  FACULTY_LOGIN,
  args,
  count,
  percentile,
  ms,
  prnFor,
  realtimeUrl,
  reasons,
  say,
  signIn,
  sleep,
  summary,
} from './common.mjs';

const options = args({
  students: '350',
  minutes: '10',
  'save-every': '5',
  ramp: '60',
  reconnect: '0.1',
  cut: '0',
});

const APP_URL = options.url ?? process.env.LOAD_APP_URL;
const PASSWORD = process.env.LOAD_PASSWORD;
const FACULTY_PASSWORD = process.env.LOAD_FACULTY_PASSWORD;
if (!APP_URL || !PASSWORD || !FACULTY_PASSWORD) {
  say('Needs --url, and LOAD_PASSWORD and LOAD_FACULTY_PASSWORD from `fixture.mjs setup`.');
  process.exit(2);
}
const RT_URL = realtimeUrl(APP_URL, options['rt-url'] ?? process.env.LOAD_RT_URL);
const STUDENTS = Number(options.students);
const MINUTES = Number(options.minutes);
const SAVE_EVERY_MS = Number(options['save-every']) * 1000;
const RAMP_MS = Number(options.ramp) * 1000;
const RECONNECT_SHARE = Number(options.reconnect);
/** --cut <seconds>: one student offline that long, answers queued (G5.2). */
const CUT_MS = Number(options.cut) * 1000;
/**
 * --drill: a failure drill is running (docs/runbook/failure-drills.md).
 * Saves may fail while a service restarts; what must hold is that none is
 * lost and every paper is in. Without it the spec's budget applies: not one
 * save may fail even once.
 */
const DRILL = Boolean(options.drill);
const HEARTBEAT_MS = 5000;

/**
 * The question ids on the exam page, from the data Next serialises into it —
 * the same ids the exam screen saves against. Saves of any other id are
 * refused (`unknown-question`), so a wrong parse shows up as failed saves.
 */
function questionIdsIn(html) {
  const found = new Set();
  for (const match of html.matchAll(/questionId\\?"\s*:\s*\\?"([a-z0-9]{20,32})/g)) found.add(match[1]);
  return [...found];
}

function connect(browser) {
  return io(`${RT_URL}/live`, {
    path: '/rt/socket.io',
    transports: ['websocket'],
    extraHeaders: {cookie: browser.cookieHeader(), 'user-agent': 'sujc-load-test'},
    reconnection: false,
    timeout: 30_000,
  });
}

function connected(socket) {
  return new Promise((resolve) => {
    if (socket.connected) return resolve(true);
    const timer = setTimeout(() => resolve(false), 30_000);
    socket.once('connect', () => (clearTimeout(timer), resolve(true)));
    socket.once('connect_error', () => (clearTimeout(timer), resolve(false)));
  });
}

function ask(socket, event, payload, timeoutMs = 30_000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ok: false, reason: 'timeout'}), timeoutMs);
    socket.emit(event, payload, (result) => {
      clearTimeout(timer);
      resolve(result ?? {ok: false, reason: 'no-ack'});
    });
  });
}

const stats = {
  loginMs: [],
  loginFailed: new Map(),
  flowMs: [],
  flowFailed: new Map(),
  lobby: 0,
  lobbyFailed: new Map(),
  broadcastMs: [],
  examPageMs: [],
  examPageFailed: new Map(),
  rejoinFailed: 0,
  saveMs: [],
  saveFailed: new Map(),
  reconnects: 0,
  reconnectFailed: 0,
  unplanned: 0,
  recovered: 0,
  unrecovered: 0,
  retriedSaves: 0,
  closedSaves: 0,
  longestOutageMs: 0,
  lostAnswers: 0,
  cut: {started: false, back: false, queued: 0, flushMs: 0, saved: false},
  autoSubmitted: 0,
  submitted: 0,
  submitFailed: new Map(),
};

async function main() {
  say(`Live-exam load test · ${STUDENTS} students · ${MINUTES} min · save every ${SAVE_EVERY_MS / 1000} s`);
  say(`  app ${APP_URL}   realtime ${RT_URL}\n`);

  const students = Array.from({length: STUDENTS}, (_, index) => ({
    index,
    prn: prnFor(index),
    browser: new Browser(APP_URL),
    socket: null,
  }));

  // --- 1–2. Sign in, instructions, lobby -----------------------------------
  say(`Signing in and walking to the lobby (ramp ${RAMP_MS / 1000} s)…`);
  const rampStart = Date.now();
  let liveExamId = null;
  const started = new Map();

  await Promise.all(
    students.map(async (student) => {
      await sleep((student.index / STUDENTS) * RAMP_MS);
      const {browser} = student;

      const login = await signIn(browser, student.prn, PASSWORD).catch((error) => ({
        ok: false,
        reason: error?.cause?.code ?? error?.name ?? 'error',
      }));
      if (!login.ok) return count(stats.loginFailed, login.reason);
      stats.loginMs.push(login.took);

      const flowStart = Date.now();
      try {
        const code = await browser.page('/s/live');
        if (code.status !== 200) return count(stats.flowFailed, `code page ${code.status}`);
        const path = `/s/live/${EXAM_CODE}/instructions`;
        const instructions = await browser.page(path);
        if (instructions.status !== 200 || !instructions.url.endsWith(path)) {
          // Sent back to the code page: its ?error= says why (nomatch, started, limited).
          const why = new URL(instructions.url).searchParams.get('error');
          return count(stats.flowFailed, `instructions ${why ?? instructions.status}`);
        }
        const agreed = await browser.submit(path, instructions.html, {code: EXAM_CODE, agree: 'on'});
        if (agreed.status !== 303 && agreed.status !== 302) {
          return count(stats.flowFailed, `agree ${agreed.status}`);
        }
        const lobbyPage = await browser.page(`/s/live/${EXAM_CODE}`);
        if (lobbyPage.status !== 200) return count(stats.flowFailed, `lobby page ${lobbyPage.status}`);
      } catch (error) {
        return count(stats.flowFailed, error?.cause?.code ?? error?.name ?? 'error');
      }
      stats.flowMs.push(Date.now() - flowStart);

      const socket = connect(browser);
      student.socket = socket;
      if (!(await connected(socket))) return count(stats.lobbyFailed, 'connect');
      socket.on('exam:started', (payload) => {
        started.set(student.index, {at: Date.now(), attemptId: payload.attemptId});
      });
      const joined = await ask(socket, 'lobby:join', {
        code: EXAM_CODE,
        device: {ua: 'sujc-load-test', screen: '1366x768', lab: 'Load lab'},
      });
      if (!joined?.ok) return count(stats.lobbyFailed, joined?.reason ?? 'refused');
      liveExamId ??= joined.exam.id;
      stats.lobby += 1;
    }),
  );
  say(`  signed in ${stats.loginMs.length} · in the lobby ${stats.lobby} · ${Math.round((Date.now() - rampStart) / 1000)} s`);
  if (!liveExamId) throw new Error('nobody reached the lobby; is the fixture set up?');

  // --- 3. The teacher starts ------------------------------------------------
  say('The teacher starts the exam…');
  const teacher = new Browser(APP_URL);
  const teacherLogin = await signIn(teacher, FACULTY_LOGIN, FACULTY_PASSWORD);
  if (!teacherLogin.ok) throw new Error(`the teacher could not sign in (${teacherLogin.reason})`);
  const teacherSocket = connect(teacher);
  if (!(await connected(teacherSocket))) throw new Error('the teacher socket did not connect');
  await ask(teacherSocket, 'faculty:watch', {liveExamId});

  const startAt = Date.now();
  const start = await ask(teacherSocket, 'exam:start', {liveExamId}, 120_000);
  if (start?.ok === false) throw new Error(`exam:start refused (${start.reason})`);
  const waitUntil = Date.now() + 30_000;
  while (started.size < stats.lobby && Date.now() < waitUntil) await sleep(100);
  for (const entry of started.values()) stats.broadcastMs.push(entry.at - startAt);
  say(`  paper opened on ${started.size} of ${stats.lobby} screens`);

  // --- 4. Writing -----------------------------------------------------------
  say(`Writing for ${MINUTES} minutes…`);
  const until = Date.now() + MINUTES * 60_000;
  const reconnecting = new Set(
    students
      .filter(() => Math.random() < RECONNECT_SHARE)
      .map((student) => student.index),
  );

  await Promise.all(
    students.map(async (student) => {
      const begun = started.get(student.index);
      if (!begun) return;
      const {browser} = student;

      // The lobby page unmounts; the exam page renders and opens its own socket.
      student.socket?.close();
      const pageStart = Date.now();
      let questionIds = [];
      try {
        const page = await browser.page(`/s/exam/${begun.attemptId}`);
        if (page.status !== 200) count(stats.examPageFailed, String(page.status));
        else stats.examPageMs.push(Date.now() - pageStart);
        questionIds = questionIdsIn(page.html);
      } catch (error) {
        count(stats.examPageFailed, error?.cause?.code ?? error?.name ?? 'error');
      }

      // A socket that, like the exam screen's, reconnects by itself when the
      // server drops it (an app or Redis restart) and says who it is again.
      let socket = null;
      let leaving = false;
      const open = async () => {
        socket = connect(browser);
        if (!(await connected(socket))) return false;
        socket.on('disconnect', (reason) => {
          if (leaving || reason === 'io client disconnect') return;
          stats.unplanned += 1;
          void (async () => {
            const giveUp = Date.now() + 120_000;
            while (!leaving && Date.now() < giveUp) {
              await sleep(2000);
              if (await open()) {
                stats.recovered += 1;
                return;
              }
            }
            if (!leaving) stats.unrecovered += 1;
          })();
        });
        const result = await ask(socket, 'exam:join', {liveExamId});
        return Boolean(result?.ok);
      };
      if (!(await open())) stats.rejoinFailed += 1;

      const beat = setInterval(() => {
        if (socket?.connected) {
          socket.emit('heartbeat', {answered: 0, total: questionIds.length, currentSection: 'Q1', fullscreen: true});
        }
      }, HEARTBEAT_MS);

      // One planned drop and reconnect, somewhere in the middle of the paper.
      const span = until - Date.now();
      const dropAt = reconnecting.has(student.index)
        ? Date.now() + (0.2 + Math.random() * 0.6) * span
        : Infinity;
      let dropped = false;
      // --cut: the first student loses the network at 40 % of the paper.
      const cutFrom = CUT_MS > 0 && student.index === 0 ? Date.now() + 0.4 * span : Infinity;
      const cutTo = cutFrom + CUT_MS;

      // Answers not yet acknowledged, oldest first — the exam screen's
      // IndexedDB buffer. Sent together; kept until the server says yes.
      const pending = [];
      let failingSince = null;
      const flush = async () => {
        if (pending.length === 0) return true;
        const batch = pending.slice();
        const at = Date.now();
        try {
          const response = await browser.postJson(`/api/attempts/${begun.attemptId}/save`, {answers: batch});
          if (response.ok) {
            stats.saveMs.push(Date.now() - at);
            pending.splice(0, batch.length);
            if (failingSince !== null) {
              stats.retriedSaves += 1;
              stats.longestOutageMs = Math.max(stats.longestOutageMs, Date.now() - failingSince);
            }
            failingSince = null;
            return true;
          }
          // The paper closed under us (deadline or teacher): nothing to lose.
          if (response.status === 409) {
            stats.closedSaves += 1;
            pending.length = 0;
            return true;
          }
          count(stats.saveFailed, String(response.status));
        } catch (error) {
          count(stats.saveFailed, error?.cause?.code ?? error?.name ?? 'error');
        }
        failingSince ??= Date.now();
        return false;
      };

      await sleep(Math.random() * SAVE_EVERY_MS);
      let n = 0;
      while (Date.now() < until) {
        if (!dropped && Date.now() >= dropAt) {
          dropped = true;
          stats.reconnects += 1;
          leaving = true;
          socket.close();
          await sleep(1000 + Math.random() * 4000);
          leaving = false;
          if (!(await open())) stats.reconnectFailed += 1;
        }

        if (questionIds.length) {
          pending.push({
            questionId: questionIds[n % questionIds.length],
            answer: {kind: 'text', value: `load answer ${n}`},
            visited: true,
            timeSpentS: SAVE_EVERY_MS / 1000,
          });
        }

        const now = Date.now();
        if (now >= cutFrom && now < cutTo) {
          // Offline: the socket is gone and nothing reaches the server.
          if (!stats.cut.started) {
            stats.cut.started = true;
            leaving = true;
            socket.close();
          }
          stats.cut.queued = pending.length;
        } else {
          if (stats.cut.started && !stats.cut.back && student.index === 0) {
            stats.cut.back = true;
            leaving = false;
            await open();
            const at = Date.now();
            const ok = await flush();
            stats.cut.flushMs = Date.now() - at;
            stats.cut.saved = ok;
          } else {
            await flush();
          }
        }
        n += 1;
        await sleep(failingSince !== null ? 2000 : SAVE_EVERY_MS);
      }
      clearInterval(beat);

      // Whatever is still buffered gets two more minutes, as the screen would.
      const lastChance = Date.now() + 120_000;
      while (pending.length > 0 && Date.now() < lastChance) {
        if (await flush()) break;
        await sleep(2000);
      }
      stats.lostAnswers += pending.length;

      // --- 5. Submit, spread over half a minute like a hall at the bell ----
      await sleep(Math.random() * 30_000);
      try {
        const response = await browser.request(`/api/attempts/${begun.attemptId}/submit`, {
          method: 'POST',
          body: '{}',
          headers: {'content-type': 'application/json', origin: browser.origin},
        });
        const body = await response.json().catch(() => ({}));
        if (response.ok) {
          stats.submitted += 1;
          if (body.alreadySubmitted) stats.autoSubmitted += 1;
        } else count(stats.submitFailed, String(response.status));
      } catch (error) {
        count(stats.submitFailed, error?.cause?.code ?? error?.name ?? 'error');
      }
      leaving = true;
      socket?.close();
    }),
  );

  // The control room reconnects after a restart; so does this teacher.
  let control = teacherSocket;
  if (!control.connected) {
    control = connect(teacher);
    if (await connected(control)) await ask(control, 'faculty:watch', {liveExamId});
  }
  const ended = await ask(control, 'exam:end', {liveExamId}, 120_000);
  if (ended?.ok === false) say(`  the teacher could not end the exam (${ended.reason})`);
  control.close();
  report();
}

function report() {
  const failedSaves = [...stats.saveFailed.values()].reduce((a, b) => a + b, 0);
  const budgets = DRILL
    ? [
        ['no answer lost', stats.lostAnswers === 0 && stats.saveMs.length > 0],
        ['every dropped socket came back', stats.unrecovered === 0],
        [`submitted ${STUDENTS}/${STUDENTS}`, stats.submitted === STUDENTS],
      ]
    : [
        ['save p95 < 500 ms', stats.saveMs.length > 0 && percentile(stats.saveMs, 95) < 500],
        ['start broadcast p95 < 2 s', stats.broadcastMs.length > 0 && percentile(stats.broadcastMs, 95) < 2000],
        ['zero failed saves', failedSaves === 0 && stats.saveMs.length > 0],
        ['no answer lost', stats.lostAnswers === 0],
        [`submitted ${STUDENTS}/${STUDENTS}`, stats.submitted === STUDENTS],
      ];

  say('\n─────────────────────────────────────────────────────────────');
  say(`Students          ${STUDENTS} · signed in ${stats.loginMs.length} · lobby ${stats.lobby} · started ${stats.broadcastMs.length}`);
  say(`Sign-in           ${summary(stats.loginMs)}`);
  if (stats.loginFailed.size) say(`  failed          ${reasons(stats.loginFailed)}`);
  say(`Code → lobby      ${summary(stats.flowMs)}`);
  if (stats.flowFailed.size) say(`  failed          ${reasons(stats.flowFailed)}`);
  if (stats.lobbyFailed.size) say(`Lobby refused     ${reasons(stats.lobbyFailed)}`);
  say(`Start broadcast   ${summary(stats.broadcastMs)}`);
  say(`Exam page         ${summary(stats.examPageMs)}`);
  if (stats.examPageFailed.size) say(`  failed          ${reasons(stats.examPageFailed)}`);
  if (stats.rejoinFailed) say(`Socket rejoin     ${stats.rejoinFailed} failed`);
  say(`Saves             ${summary(stats.saveMs)}`);
  say(`  failed once    ${failedSaves}${stats.saveFailed.size ? ` (${reasons(stats.saveFailed)})` : ''} · saved on retry ${stats.retriedSaves} · longest outage ${ms(stats.longestOutageMs)}`);
  say(`  answers lost   ${stats.lostAnswers}${stats.closedSaves ? ` · ${stats.closedSaves} arrived after the paper closed` : ''}`);
  say(`Reconnects        planned ${stats.reconnects} (${stats.reconnectFailed} failed) · server-side drops ${stats.unplanned}, back ${stats.recovered}, not back ${stats.unrecovered}`);
  if (CUT_MS > 0) {
    say(`Network cut       ${CUT_MS / 1000} s · ${stats.cut.queued} answers queued · ${stats.cut.saved ? `saved ${ms(stats.cut.flushMs)} after reconnecting` : 'NOT saved'}`);
  }
  say(`Submitted         ${stats.submitted}/${STUDENTS}${stats.autoSubmitted ? ` (${stats.autoSubmitted} already auto-submitted)` : ''}${stats.submitFailed.size ? ` · failed ${reasons(stats.submitFailed)}` : ''}`);
  say('');
  for (const [name, ok] of budgets) say(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`);
  say('─────────────────────────────────────────────────────────────');
  say('CPU, memory and database connections: from scripts/load/server-stats.sh on the server.\n');

  if (options.out) {
    const p = (values) => ({
      p50: percentile(values, 50),
      p95: percentile(values, 95),
      p99: percentile(values, 99),
      n: values.length,
    });
    writeFileSync(
      options.out,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          url: APP_URL,
          students: STUDENTS,
          minutes: MINUTES,
          signIn: p(stats.loginMs),
          codeToLobby: p(stats.flowMs),
          broadcast: p(stats.broadcastMs),
          examPage: p(stats.examPageMs),
          save: p(stats.saveMs),
          failedSaves,
          retriedSaves: stats.retriedSaves,
          longestOutageMs: stats.longestOutageMs,
          lostAnswers: stats.lostAnswers,
          reconnects: stats.reconnects,
          reconnectFailed: stats.reconnectFailed,
          unplannedDrops: stats.unplanned,
          recovered: stats.recovered,
          unrecovered: stats.unrecovered,
          cut: CUT_MS > 0 ? stats.cut : null,
          autoSubmitted: stats.autoSubmitted,
          submitted: stats.submitted,
          failures: {
            signIn: Object.fromEntries(stats.loginFailed),
            flow: Object.fromEntries(stats.flowFailed),
            lobby: Object.fromEntries(stats.lobbyFailed),
            examPage: Object.fromEntries(stats.examPageFailed),
            save: Object.fromEntries(stats.saveFailed),
            submit: Object.fromEntries(stats.submitFailed),
          },
          budgets: Object.fromEntries(budgets),
        },
        null,
        2,
      ),
    );
    say(`Written to ${options.out}`);
  }
  process.exitCode = budgets.every(([, ok]) => ok) ? 0 : 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  report();
  process.exitCode = 1;
}).finally(() => setTimeout(() => process.exit(process.exitCode ?? 0), 500));
