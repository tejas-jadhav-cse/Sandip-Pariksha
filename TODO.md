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
- [ ] **`SECURITY.md`** — the OWASP top-10 review checklist is M10.
- [ ] **Load test** — `tests/load/live-exam.js` (350 VUs) is M9/M10.
- [ ] **`prisma.config.ts`** — the seed command lives in `package.json#prisma`,
      which Prisma 6 deprecates and Prisma 7 removes. Move it when the stack is
      next upgraded; it is a two-line change and nothing depends on the timing.
- [ ] **`pnpm db:reset` needs a person** — Prisma's CLI refuses `migrate reset`
      when it detects an AI agent, so an agent cannot run it unattended. Run it
      yourself when a milestone's Definition of Done calls for it; M1's was
      verified this way on 8 December 2026.
- [ ] **Per-IP sign-in limit vs a NATed lab** — spec §16 sets 20 attempts per
      minute per IP. If a computer lab reaches the server through one shared
      address, a class signing in together trips it for everyone. Check what
      `requestContext()` actually sees from the lab PCs through Caddy before the
      first live exam; `clearIpLimit()` in `lib/auth/lockout.ts` is the manual
      way out, and a per-lab allowance would be the fix if it is a real problem.
