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

- [ ] **Marathi review** — every string in `messages/mr.json` is a machine draft
      written during M0. A native speaker must review before go-live
      (spec §16 i18n). See `messages/README.md`.
- [ ] **Domain icons beyond navigation** — the sidebars now use lucide-react
      (DECISIONS.md D-13). Chapter, question-type and status icons still need
      picking as those screens are built.
- [ ] **Mobile bottom tab bar** — `STUDENT_MOBILE_TABS` is defined in
      `components/shell/nav-items.ts` but not rendered yet; it arrives with the
      student home screen (M10).
- [ ] **`docker/compose.prod.yml`** — Caddy, HTTPS and the service graph are in
      place; the nightly `pg_dump` + object-store mirror backup container, resource
      limits and the restore runbook are M10.
- [ ] **`SECURITY.md`** — written, covering the proxy trust boundary, sign-in
      throttling, passwords, sessions and audit. The OWASP top-10 review
      checklist spec §16 asks for is still M10.
- [ ] **Load test** — `tests/load/live-exam.js` (350 VUs) is M9/M10.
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
- [ ] **Student analytics profile** — `/f/students/[id]` exists from M3 because
      every name in the table links to it, but it renders the placeholder until
      M10 builds the profile (spec §14.2).
- [ ] **Faculty batch scope** — `FacultyProfile.batchScope` is in the schema
      and empty for everyone, which means "every batch" (spec §1: off at
      launch). No screen sets it yet.
