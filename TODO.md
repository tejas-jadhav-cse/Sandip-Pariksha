# TODO

Everything deferred, placeholdered or awaiting an answer. Nothing here is
silently skipped — each line says who or what unblocks it.

## Placeholders in the code (spec §20)

- [ ] **`[LMS ADDRESS]`** — production domain. Currently in `.env.example`
      (`APP_URL`, `REALTIME_URL`) and will appear on printed login slips (M3).
      Needs: the college's DNS name.
- [ ] **`[EXAM DATE]`** — HSC IT board exam date for the student-home
      countdown. Will live in `Setting.boardExamDate` (M1 seeds it empty).
      Needs: the MSBSHSE timetable.
- [ ] **Student import column list** — `CLAUDE.md` §13.5 marks the final column
      set as pending the department's confirmation. The importer (M3) accepts
      header aliases and dumps unknown columns into `StudentProfile.extra`, so
      this is not blocking, but the template should match the ERP export.
- [ ] **Real syllabus files** — chapter → topic → concept for XII Science and
      XII Commerce. M1 seeds three sample concepts per chapter under two sample
      topics, each marked `[Sample]` in its summary (DECISIONS.md D-22); the
      real tree comes in through the M4 syllabus import and replaces them.
- [ ] **MSBSHSE exam-screen screenshots** — needed to match the board software
      pixel-for-pixel in M7. Layout constants are isolated in
      `components/exam/layout.ts` so this can be tuned without a rewrite.
- [ ] **College logo and (optional) student photos** — the exam top bar and the
      login slips have slots for both.

## Open questions for the client

- [ ] **Q4 / Q5 partial marking** — confirm against the current board marking
      scheme that any wrong option scores the whole question zero, and that
      correct options otherwise earn 1 mark each (spec §9.2).
- [ ] **Q7 ">5 attempted"** — confirm that the first five attempted answers
      count and the rest are ignored, rather than the best five.
- [x] ~~Concept codes across syllabus versions~~ — decided: unique per version
      (DECISIONS.md D-15).
- [x] ~~Q6 MATCH granularity~~ — decided: one bank item per pair
      (DECISIONS.md D-16).

## Deferred work

- [ ] **Marathi review** — all 1440 strings in `messages/mr.json` are machine
      drafts: the M0 ones written then, the M10 analytics, admin and deploy
      ones as those screens were built. A native speaker must review before
      go-live (spec §16 i18n). Start with the analytics screens — they carry
      sentences rather than labels, which is where a machine draft reads
      wrong. See `messages/README.md`.
- [ ] **The dev server runs out of memory during the full e2e suite** — it
      reaches 4–5 GB over fifteen minutes and can be killed partway, which
      reads as ERR_CONNECTION_REFUSED in whatever spec was running. Not an
      application fault and not worth chasing while `next dev` is what the
      suite runs against; CI should run it against a production build.
- [ ] **Search does not highlight matches** — `/s/search` finds concepts by
      name and summary (spec §3.1 Phase 1) but does not mark the matched words
      the way design/SearchMobile.dc.html does. Marking them safely means
      building the string from pieces rather than interpolating HTML; it waits
      for the Phase 2 full-text search, which has snippets worth marking.
- [ ] **No readiness history** — "+6 since last week" recomputes from the
      mocks that existed then (DECISIONS.md D-71). A real trend line needs a
      row per student per week; add it when somebody asks for the chart.
- [ ] **Question health and content-usage correlation** — spec §14.3's Phase 2
      half. `/f/analytics` has the distribution, the ends of the class, the
      inactive list and the per-paper report; "too easy / too hard / negative
      discrimination" and "did opening the notes help" are not there, and are
      deliberately absent rather than approximated.
- [ ] **Backup volume is invisible in development** — `/sa/backups` reads
      `BACKUP_DIR` (`/backups` in production, nothing on a laptop) and says so
      rather than erroring. Nothing to fix; noted so the empty list is not
      mistaken for a broken page.
- [ ] **Domain icons beyond navigation** — the sidebars now use lucide-react
      (DECISIONS.md D-13). Chapter, question-type and status icons still need
      picking as those screens are built.
- [x] **Mobile bottom tab bar** — rendered in M10 (`components/shell/MobileTabs.tsx`),
      students only, below 768px.
- [x] ~~**`docker/compose.prod.yml`**~~ — Caddy, HTTPS, the service graph, the
      nightly `pg_dump` + object-store mirror backup container, resource limits
      and the restore runbook are all in place. What has **not** happened is a
      `docker compose -f docker/compose.prod.yml up -d` on a clean VM, which
      M10's Definition of Done asks for and which needs a machine that is not
      a developer's laptop.
- [ ] **The OWASP top-10 review checklist** — `SECURITY.md` covers the proxy
      trust boundary, sign-in throttling, passwords, sessions and audit, and
      still says the checklist spec §16 asks for "lands in M10". M10 is
      finished and it was not written. It is a read-through of ten categories
      against code that already exists, so it is an afternoon — but it is an
      afternoon nobody has spent, and the spec asks for it before go-live.
- [x] **Load test** — `tests/load/live-exam.mjs` (M9.5, D-65). Node rather
      than k6, because the thing under load speaks Socket.IO 4. Run it against
      a production build: the dev server’s save p95 is several times the real
      figure. 350 VUs on staging is still a before-every-exam item below.
- [ ] **Every autosave reads the whole paper** — `saveExamAnswers` calls
      `loadAttemptFor`, which loads the paper, its items and every question on
      it, to map one shuffled answer back to canonical. At 100 students that
      is 53 ms p95 (D-66), comfortably inside the 500 ms budget, so it is left
      alone: caching a paper per attempt is a correctness risk and nothing is
      asking for it yet. Revisit if a 350-VU staging run gets close.
- [ ] **`prisma.config.ts`** — the seed command lives in `package.json#prisma`,
      which Prisma 6 deprecates and Prisma 7 removes. Move it when the stack is
      next upgraded; it is a two-line change and nothing depends on the timing.
- [ ] **`pnpm db:reset` needs a person** — Prisma's CLI refuses `migrate reset`
      when it detects an AI agent, so an agent cannot run it unattended. Run it
      yourself when a milestone's Definition of Done calls for it; M1's was
      verified this way on 8 December 2026.
- [ ] **The college's own ranges, and the proxy secret** — the per-address
      sign-in limit now defaults to 600 a minute and `security.trustedNetworks`
      starts empty (DECISIONS.md D-25). Before the first live exam: set
      `TRUSTED_PROXY_SECRET` in production `.env`, then confirm from an audit
      row what address a lab PC actually arrives as, and put that range in
      `security.trustedNetworks`. Both steps are written up in SECURITY.md.
      Until the secret is set the app records no client address at all, so the
      per-address limit is inactive and `AuditLog.ip` is null.
- [ ] **Unicode names on printed slips** — `lib/pdf/slips.ts` embeds pdf-lib's
      standard fonts, which can only encode Latin-1. A Devanagari name in the
      ERP export is replaced with `?` rather than throwing, so one name can
      never take down a whole class's print job, but the slip is then wrong for
      that student. Embedding Noto Sans Devanagari (already a dependency for
      the UI) fixes it; it needs `@pdf-lib/fontkit` and a subsetting step.
- [x] ~~**Student analytics profile**~~ — `/f/students/[id]` renders the real
      profile from M10: mastery heat-map, question-type accuracy against the
      batch, the tests table and the private note (spec §14.2).
- [ ] **Faculty batch scope** — `FacultyProfile.batchScope` is in the schema
      and empty for everyone, which means "every batch" (spec §1: off at
      launch). No screen sets it yet.
- [ ] **Real syllabus files** — the seed carries two to four SAMPLE concepts a
      chapter (spec §20). The super admin's import (§13.1) is what loads the
      real tree; until the college supplies it, every chapter screen shows
      sample concepts with `[Sample]` summaries.
- [ ] **Who uploaded this** — design/StudentChapter.dc.html captions the mind
      map "Chapter mind map PDF · uploaded by Prof. Deshmukh". `ContentItem` records
      `uploadedById`, so it is a join away; left out of M4 because nothing else
      on the student side names a teacher yet.
- [ ] **The super admin's sidebar footer shows the email twice** — the app
      shell draws name over login id, and for the super admin both are the
      email address. It should say "Super admin" underneath. M10's polish pass
      was where this was meant to happen and it did not; it is a one-line
      change in the shell.
- [ ] **Scanned PDFs have no text** — `extractPdfText` reports
      `looksScanned`, and the content manager shows "no text found" on the
      slot, but nothing tells the teacher at upload time and there is no OCR.
      Search over notes is Phase 2 (spec §3.2); revisit then.
- [ ] **Bulk ZIP size** — the archive is capped at 200 MB and read into memory
      to unzip. That is fine for a chapter at a time, which is how §13.4
      describes it. A whole-syllabus upload would want streaming.
- [ ] **Marathi for the new screens** — `syllabusAdmin`, `content` and
      `syllabus` namespaces are machine-drafted like the rest (spec §16), and
      the board's "OR" is left untranslated in the chapter's marks line
      because that is the word printed on the paper.
- [ ] **Student routes must serialise through `lib/questions/serialize.ts`** —
      M6 and M7 build the paper a student sees. Every payload goes through
      `toStudentQuestion` / `toReviewQuestion`; `hasNoSecrets` exists so a test
      can assert it rather than a reviewer having to notice (spec §8.3).
- [ ] **The §13.3 paper template has no download yet** — `lib/importers/paper.ts`
      parses and checks a paper workbook against the stream blueprint, and
      its unit tests build one by hand. M9 was meant to bring the downloadable
      template and the screen that uploads it; live exams got their papers
      from the builder instead, so neither was built. `/api/templates` has
      questions, students and syllabus, and no paper.
- [ ] **The question bank shows the newest 500** — the filters run in the
      database (D-43), but the page itself is not paged. Six chapters at three
      questions a cell is comfortably inside it; a real bank two years in is
      not. Paging, or a count-and-narrow prompt, before the second cohort.
- [ ] **Images are per question, not deduplicated** — the same diagram used by
      four questions is stored four times (D-42). The files are small and the
      alternative is a shared library with reference counting; revisit if a
      chapter's uploads get heavy.
- [ ] **Marathi for the question bank** — the `questions` namespace is
      machine-drafted like the rest (spec §16). The question type names
      ("Fill in the blanks", "Match the following") are board vocabulary and
      want a teacher's eye, not a translator's.
- [x] ~~**Q6 distractors are per pair**~~ — `lib/engine/match.ts` assembles a
      Q6 from four pairs and picks a distractor for the fifth right-hand item
      (D-16), with its own unit tests.
- [ ] **Confirm Q4/Q5 partial marking and the Q7 ">5 attempted" rule** — spec
      §9.2 flags both. They are now settings with the spec's defaults
      (`scoring.mcqWrongOptionZeroes`, `scoring.mcqPartialCredit`,
      `scoring.q7Counted`), so the answer is a row in `Setting`, not a release.
      The super admin screen that edits them is `/sa/rules`, in M10.
- [ ] **The weak-concepts button is a link, not a test** — a concept card
      starts a ten-question test on its own concept (D-49), and
      `generateConceptTest` already does a round-robin across several. The
      home page's "practise these weak concepts" link goes to `/s/practice`
      instead of drawing a paper from the weak list, which is what the design
      shows and what M10 was supposed to wire.
- [ ] **Practice answers are not autosaved** — the instant-feedback runner
      posts one answer at a time and keeps the draft in React state, so a
      refresh mid-question loses the box. The exam screen's IndexedDB buffer
      and debounced autosave (spec §10.2) are M7's, and the attempt itself is
      already on the server, so what is lost is one unsent answer.
- [ ] **Marathi for practice** — the `practice` namespace is machine-drafted
      like the rest (spec §16). The section names ("Match the following",
      "Fill in the blanks") are board vocabulary and want a teacher's eye.
- [ ] **A reconnect does not re-enter full screen** — the warning banner's
      "Back to full screen" button does, but a student who reloads mid-paper
      lands in the exam without it. The browser will not grant full screen
      without a gesture, so this needs a small "you are not in full screen"
      prompt rather than a silent request (spec §11).
- [ ] **Dev-tools detection is a window-size heuristic** — it misses an
      undocked window and fires on a very narrow one. The `debugger`-timing
      check spec §11 also mentions was left out deliberately: it freezes the
      tab for anyone who has dev tools open for an innocent reason, during
      their exam. Revisit with Safe Exam Browser in Phase 2.
- [ ] **The exam screen has no Marathi review** — the `exam` namespace is
      machine-drafted. The board's answer-writing rules (spec §2.2) are
      reproduced there and want a teacher's eye more than anything else in
      the app.
- [ ] **Student photos are a placeholder** — the top bar has the slot the
      board's software has (spec §10.1); nothing uploads into it yet.

## Before every live exam

A checklist, not a backlog: these are run each time, not finished once.

- [ ] **Start the background worker** — `pnpm worker`, or the `worker` service
      in Docker. Papers close without it (D-55), but only when something
      touches them; with it they close on time. Every `/f` screen shows a red
      banner when it is not running, and `/api/health` reports `worker`.
- [ ] **Check `/api/health`** — `checks.database` and `checks.worker` both
      true, from the machine the lab PCs will use.
- [ ] **Run the load test on staging** with 350 virtual students (spec §19):
      `VUS=350 MINUTES=10 LOAD_APP_URL=<staging> node tests/load/live-exam.mjs`,
      against a production build. Then a dry run with one class on the real
      lab PCs.
- [ ] **Start the realtime server** — `pnpm realtime:start`, answering on
      `/rt/health`. Without it the lobby never fills and nothing the control
      room sends reaches a screen. In production check that Caddy still routes
      `/rt/*` with the websocket upgrade intact.
- [ ] **Confirm the lab screens are at least 1024 × 768** — anything smaller
      gets "Open this exam on a desktop" and cannot sit the paper.
- [ ] **The by-paper tab still lists one card per student mock** — the
      by-question view is the answer for generated mocks (D-61), and by paper
      comes into its own with M9's model, PYQ and live papers, where every
      student sat the same thing.
- [ ] **Keyword hints are a word match** — half a marking point's significant
      words appearing in the answer turns the chip green. Deliberately loose
      (a false green a teacher corrects costs nothing, a missed one has them
      hunting), but it has had no teacher's eye on it yet.
- [ ] **Marathi for checking** — the `checking` and `admin` namespaces are
      machine-drafted like the rest (spec §16).
- [ ] **Release-or-keep has no button yet** — `releaseReservedQuestions` and
      `releaseQuestionsAction` are built and audited (D-62); the control room
      that offers the choice is M9 step 4. Until then a live paper's
      questions stay reserved, which is the safe default.
- [ ] **No roadmap design files** — `design-roadmaps.zip` was never supplied,
      so the roadmap screens are built from the spec's own descriptions.
      Worth a look before go-live.
- [ ] **The viewer needs the roadmap origin running** — `pnpm roadmaps:dev`
      alongside `pnpm dev`, or the poster frame is empty. In Docker the
      `roadmaps` service covers it; in development it is a second terminal
      somebody has to remember.
- [ ] **The context bar is a label, not a picker** — M10A §2.1 asks for a
      School › Class › Course › Subject picker. The bar now says where you
      are on the question bank, syllabus content and roadmap screens, and
      each keeps its own course switcher. Making the bar itself the picker
      waits for a course to have a second subject, which none has.
- [ ] **The roadmap board does not poll** — a row that is rendering says so,
      with the step and a bar, but only refreshes when the page does. A
      render takes about five seconds, so a teacher who uploads seven files
      reloads once. Worth a poll or a socket when somebody minds.
- [ ] **"Skill Oriented Practicals" is still not its own unit** — the
      complete-syllabus poster has a seventh band the six-chapter blueprint
      does not cover. It appears in the student List and in search, which is
      what the owner asked for, but it is not yet filed in the faculty
      syllabus as a separate unit flagged "Practicals — not in board paper".
      It needs no blueprint and no question-bank chapter, so it can never
      reach a paper or a practice set.
- [ ] **A chapter's syllabus is seeded once, by hand** — `Seed syllabus` on
      the board reads a chapter's concept list off its poster and adds what
      is missing. Nothing does it automatically on upload, deliberately: a
      teacher sees the diff and decides. XII Science is seeded (42 topics,
      192 concepts); Commerce has no roadmaps yet.
- [ ] **No `/f/papers` or `/f/announcements` screen** — both had a sidebar item
      pointing at a route that does not exist, which told a teacher the screen
      was there. The items are removed until the screens are built. Papers
      should be **per subject** when it arrives (M10A §2.1), listing the
      subject's model papers, PYQ papers and test series; announcements are
      Phase 2 in the build spec.
- [ ] **The import button stays disabled after the work is done** — the
      students screen shows "18 students created" while the button is still
      pending through the revalidation. Nothing is lost and the message is up,
      but it reads as if the page is stuck. Worth a look when that screen is
      next touched.

## From student experience v2 (14 Dec 2026)

- Faculty screen to upload a **model paper** or **PYQ paper** (the paper
  importer already takes the kind; only `/f/live/new` calls it today). Until
  then the student Tests › Papers tab is empty on real data (D-112).
- Faculty UI to create a **test series** (Phase 2 per spec §3.2). The demo
  series in dev data was made by hand.

## From the UI polish pass (16 Dec 2026, D-120)

- The super-admin sidebar links to `/sa/years`, `/sa/rules` and
  `/sa/integrity`, which have no pages yet (they 404). Spec §12.4.
- Spec §12.4 asks for a dark super-admin sidebar; it uses the same light
  SideNav as the other roles.
- `app/f/roadmaps/page.tsx` has an English-only empty state ("No subject to put
  roadmaps against"); move it into messages/*.json.
- Dark mode itself (Phase 2): the polish pass checked every screen with the
  dark tokens forced, but the switch stays off until it is a decision (D-04).
