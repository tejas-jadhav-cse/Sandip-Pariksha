# TODO

Rewritten for launch on 17 Dec 2026 (Phase 2 §G1.2). Three lists: what was
must-fix and is now fixed, what only the owner can do, and everything else —
each with one line on why it can wait. Nothing is silently skipped.

## Must fix before launch — fixed in Phase 2 G1

- [x] **A reload during an exam left the student out of full screen with no
      prompt.** The paper is now hidden behind the warning bar until they
      press "Back to full screen" (`components/exam/ExamScreen.tsx`).
- [x] **`/sa/years`, `/sa/rules` and `/sa/integrity` were 404s** in the super
      admin's sidebar. All three are built; `/sa/rules` is where the Q4/Q5
      and Q7 answers from the board are entered, and `/f/live/new` now starts
      from `/sa/integrity`'s defaults.
- [x] **The OWASP top-10 checklist** (spec §16) is in `SECURITY.md`. The gaps
      it found that could hurt a live exam are fixed (D-132):
  - one malformed cookie or socket payload could crash the realtime server;
  - a live exam's answers opened on `/s/review` as soon as each student
    submitted, while classmates were still writing;
  - the live exam's warning limit and auto-submit were ignored (a picked
    model/PYQ paper counted no warnings at all);
  - a second device could join the same live exam; it is now refused and
    recorded as `SECOND_LOGIN`;
  - simultaneous wrong passwords could beat the five-try lockout;
  - open redirect after sign-in (`?next=/\evil.com`);
  - the faculty dashboard checked only the area, not the action;
  - uploaded roadmap HTML could make network requests from the worker;
  - the development seed (a super admin with a known password and no
    authenticator) now refuses to run with `NODE_ENV=production`.
- [x] **Seeded settings were never read** — the seed wrote keys the app does
      not use. Seeds now write exactly `SETTING_DEFAULTS` (D-132).
- [x] Stale entries removed: the super admin's doubled e-mail (fixed in
      D-120), the paper template download (`/api/templates/papers`), the
      model/PYQ upload screen (D-126), the release-questions button (control
      room), the English-only `/f/roadmaps` empty state.

## Only the owner can do these

- [ ] **Landing page (D-167): college street address and Marathi review.** The
  footer and the structured data say only "Sandip University Junior College,
  Nashik, Maharashtra". Add the street address once the college confirms it
  (`landing/messages/*.json` → `footer.address`, and `common.locality`). The
  landing page's Marathi (`landing/messages/mr.json`) is machine-drafted and
  needs a native speaker, like the LMS's.
- [ ] **Landing page performance (D-167).** Lighthouse mobile is about 70, not
  95, because of the Astryx and Next.js JavaScript (about 300 KB gzip). Decide
  whether that is acceptable or worth a lighter build.
- [ ] **Landing page on the server (D-167).** Deploy a tag that includes the
  `landing` service with `scripts/deploy.sh`, then check `/` signed out (the
  landing page), signed in (your home) and `/robots.txt`.
- [ ] **`[LMS ADDRESS]`** — the two domains (`APP_DOMAIN`, `ROADMAP_DOMAIN`);
      they go on every printed slip.
- [ ] **`[EXAM DATE]`** — `/sa/settings` → HSC IT exam date, once MSBSHSE
      publishes the timetable. Until then the countdown is hidden.
- [ ] **Confirm Q4/Q5 partial marking and the Q7 ">5 attempted" rule** with
      the current board scheme, then set them at `/sa/rules`. No release
      needed.
- [ ] **Privacy notice review** by the college (`docs/privacy/`), and set
      `PRIVACY_CONTACT` in `.env.production` (who students and parents
      write to about their data). It is a draft, not legal advice.
- [ ] **Guides**: read `docs/guides/` against the real screens once the real
      data is in; after any change run `pnpm guides:pdf` (the Marathi student
      guide is machine-drafted, like the interface strings).
- [ ] **Marathi review** — `pnpm i18n:export`, send `docs/i18n-review.csv`
      to a native speaker, `pnpm i18n:import` (see `docs/i18n-review.md`).
      The exam screen's board rules and the analytics sentences matter most.
- [ ] **The department's student import columns** — the importer accepts
      aliases and keeps unknown columns, so this only tunes the template.
- [ ] **College logo** — put the file where the web server serves it and set
      `/sa/settings` → Logo (or `APP_LOGO_PATH`). Until then the initials
      show.
- [ ] **The college's lab address range and `TRUSTED_PROXY_SECRET`** —
      written up in SECURITY.md; set before the first live exam.
- [ ] **Screenshots of the MSBSHSE exam software** — layout constants are in
      `components/exam/layout.ts` when they arrive.
- [ ] **Launch readiness** (`/sa/readiness`) all green before go-live; record the
      load test there once its report is in. Decide whether faculty should
      have it in their menu (D-129 fixes that menu; the page is at
      `/f/readiness`).
- [ ] **Load test, failure drills and lab check on the real server** —
      `docs/runbook/load-test.md`, `failure-drills.md` and `lab-check.md`;
      send back `docs/runbook/load-test-report.md` filled in (Phase 2 G5).

## Can wait — and why

After the UI review (19 Dec 2026, D-142 to D-148):

- **Upload and import messages are still English.** The screens' own errors
  are translated keys now, but `/api/questions/upload`, `/api/papers/import`,
  `/api/roadmaps/upload` and the importers' row-by-row problem text answer in
  English. Teachers read them in a table next to the row; translate when the
  importers next change.
- **`releaseQ7Q8: false` is only half honoured.** The review page hides
  checked Q7/Q8 marks for such a live exam, but the result's total still
  appears once checked. It defaults to true and no screen turns it off yet.
- **Generated paper titles are stored in English** ("Mock test · Science",
  "Custom mock · 3 chapters"). Words them in the UI language at display time
  when the Tests list next changes.
- **Home's "Average mock test" reads the latest 50 attempts** (shared with the
  faculty profile). A student with 50 newer unchecked papers would see "No
  mock test yet" while My progress shows an estimate. Only e2e accounts get
  there today.
- **Opening a sign-in page ends "view as" without an audit row** (the
  middleware has no database; Exit is audited) — D-147.
- **Tidy-ups**: `components/analytics/LinkedStatTile.tsx` copies `StatTile`
  on a ClickableCard (give `StatTile` an `href`); `Chart.tsx`'s `HeatRow` is
  unused since the heat-map cells became buttons.
- **Marathi strings added in the review are machine-drafted** and join the
  native-speaker review below.
- **The full e2e suite overloads `next dev`.** On this PC the dev server
  restarts at its memory threshold during a 248-test run (even with a 10 GB
  heap), and every test in flight then fails with "connection refused". Run
  e2e with `--workers=1` and rerun failed files on a fresh server, or run
  it in CI. Every spec passed that way on 19 Dec 2026 (D-142 to D-151).
- **`question-template.test.ts` "byte-for-byte the same" flakes rarely**
  (failed once in many runs, passed on every rerun; untouched by the review).
  Probably two builds straddling a clock tick in the workbook's metadata.

- **Launch readiness by school and subject.** Today it shows every subject
  to every teacher; there is one school and no teacher–subject link. Phase 3
  U1 brings the scoping (D-139).

- **Disconnects are not integrity events.** Spec §11 lists `DISCONNECT`
  and `RECONNECT` with their duration; the control room shows a student as
  *Disconnected*, but nothing is written to the integrity feed or the
  student's flags. Found in G5 (D-136); a lost connection is not cheating, so
  it waits for after launch.

UI (D-137, Astryx templates):

- **Dev-mode hydration warning on student Home, Result and the faculty
  dashboard** (React gives a `ProgressBar` label, or the sidebar's
  sections on a first load after a compile, a different id on the server
  and in the browser). Checked against a production build on 19 Dec 2026:
  five loads each of /s, /s/result, /s/progress, /f and /f/analytics left
  every `aria-labelledby` and `aria-describedby` pointing at an element
  that exists, with no console errors. React keeps the server's id on both
  ends of a mismatch, so the label holds either way. Dev noise only; worth
  a look only if a React upgrade changes that.
- **The sidebar does not collapse.** The left-sidebar template's collapse
  button clipped our footer (name, PRN, language, sign out), which has no
  icon form yet.

Launch and exams:

- **Every autosave reads the whole paper.** 53 ms p95 at 100 students (D-66);
  the 350-student load test in G5 decides whether it needs caching.
- **Unicode names on printed slips become `?`.** ERP names are in Latin
  script; one wrong slip is reprinted by hand. Embedding Noto Sans
  Devanagari needs `@pdf-lib/fontkit` and font subsetting.
- **Dev-tools detection is a window-size heuristic.** A browser cannot do
  better; Safe Exam Browser (Phase 2) is the real answer.
- **Keyword hints in checking are a loose word match.** A false green costs
  the teacher one look; tune after the pilot's checking (G7).
- **A published model or PYQ paper can be picked for a live exam.** The live
  rules now apply to it; whether students have seen it is the teacher's call.
- **Student photos in the exam top bar** stay out until there is photo
  data; the empty "Photo" box was removed in the UI review (D-144).

Security, low (full detail in SECURITY.md):

- [x] ~~No CSP, no request-size limit, the roadmap origin holding every
  secret, Redis without a password, the worker's browser able to reach the
  internet~~ — closed in G2 (D-133): Caddy CSP and `request_body` limits;
  the roadmap origin gets no database or Redis credentials; Redis has a
  password; every service but Caddy and the backup sits on an internal
  network with no route out.
- **Zip bombs in faculty uploads** — faculty-only, and the container memory
  limits (docs/deploy/tuning.md) cap the damage to a restart.
- **TOTP secret in plain text; a code replayable in its 90 s window** — the
  database has no published port and is on an internal network.
- **Issued passwords in Redis for 15 minutes** — Redis is password-protected
  and unreachable from outside the VM.
- **Route handlers ignore `mustChangePassword`; a socket outlives its
  session** — neither exposes data to a person who should not have it.
  (Exports are audited since G4, D-135.)
- **`pnpm audit` is advisory** — `deploy.sh` prints it on every deploy
  but does not stop one; a high advisory in a dependency the app does not
  reach should not block an exam-week fix.

Product, after launch:

- **No faculty screen for test series; no announcements** — Phase 2 in the
  spec (§3.2).
- **Question health, content-usage correlation, readiness history** — Phase 2
  analytics (§14.3); left out rather than approximated.
- **Search does not highlight matches; no text from scanned PDFs** — both
  wait for Phase 2 full-text search.
- **The question bank shows the newest 500** — enough for the first cohort;
  paging before the second.
- **The same image used by four questions is stored four times** — the
  files are small.
- **A paper-only question cannot be switched into Practice later** — rare;
  re-upload with the box ticked.
- **Faculty batch scope has no screen** — off at launch by spec §1.
- **"Skill Oriented Practicals" is not its own faculty unit** — not in the
  board paper; students already see it in the list and search.
- **The context bar is a label, not a picker** — waits for a course with a
  second subject.
- **The roadmap board does not poll while a render runs** — a render takes
  about five seconds; one reload.
- **The import button stays disabled briefly after an import** — cosmetic.
- **Practice keeps an unsent answer only in memory** — a refresh loses one
  answer, never a submitted one.
- **A dark super-admin sidebar; dark mode** — cosmetic; Phase 2 (D-04).
- **Domain icons beyond navigation** — cosmetic.
- **No roadmap design files were supplied** — the screens follow the spec's
  descriptions.

Deployment:

- **Chromium on arm64 is unverified.** The arm64 worker image builds and
  carries Playwright's Chromium, but a browser under QEMU hangs, so it was
  never launched. The first roadmap upload on the Oracle Arm VM is the test
  (docs/deploy/server-setup.md step 12.3).
- **Image sizes** — the worker is about 5 GB on disk, 2 GB of it Microsoft's
  Playwright base; the node image is 1.3 GB because it shares the app's
  production dependencies. Splitting `package.json` per service would halve
  the node image; not worth it on a 200 GB disk.

Development only:

- **`pnpm db:reset` needs a person** — Prisma refuses `migrate reset` from an
  AI agent.
- **Re-running `pnpm db:seed` fails once papers use the sample questions**
  (foreign key on `PaperItem`). `pnpm db:reset` works; production uses
  `seed:prod`, which writes no questions.
- **The dev server runs out of memory in the full e2e suite** — CI should run
  it against a production build.
- **The roadmap viewer needs `pnpm roadmaps:dev` in a second terminal** —
  Docker runs it as a service.
- **`/sa/backups` says "Nothing has been backed up yet" on a laptop** — there
  is no backup service in development. Expected, not broken.
- **`prisma.config.ts`** — the `package.json#prisma` seed key is deprecated
  in Prisma 6 and removed in 7; move it when upgrading.

## Before every live exam

Follow [docs/runbook/exam-day.md](docs/runbook/exam-day.md) (Phase 2 G7):
the day before, half an hour before, during and after.
