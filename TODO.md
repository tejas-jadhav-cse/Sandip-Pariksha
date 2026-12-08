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
      XII Commerce. M1 seeds 2–4 SAMPLE concepts per chapter; the real tree
      comes in through the M4 syllabus import.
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
- [ ] **Concept codes across syllabus versions** — `Concept.code` is globally
      unique in spec §7, which blocks reusing `SCI-3.2.1` in a later syllabus
      version. Proposal: scope it per version. Decide before the M1 migration
      is applied anywhere real.
- [ ] **Q6 MATCH granularity** — the blueprint spreads Q6's 4 marks across four
      different chapters, but the question-bank template stores a MATCH question
      as one 4-pair unit tied to a single concept. Decide which wins before the
      M6 paper engine.

## Deferred work

- [ ] **Marathi review** — every string in `messages/mr.json` is a machine draft
      written during M0. A native speaker must review before go-live
      (spec §16 i18n). See `messages/README.md`.
- [ ] **Sidebar icons** — label-only for now (DECISIONS.md D-11). Pick an icon
      set and register it on the theme.
- [ ] **Super-admin TOTP digit boxes** — `/sa/login` uses one six-digit field;
      the six separate boxes from the design land with the M2 auth work.
- [ ] **Mobile bottom tab bar** — `STUDENT_MOBILE_TABS` is defined in
      `components/shell/nav-items.ts` but not rendered yet; it arrives with the
      student home screen (M10).
- [ ] **`docker/compose.prod.yml`** — Caddy, HTTPS and the service graph are in
      place; the nightly `pg_dump` + MinIO mirror backup container, resource
      limits and the restore runbook are M10.
- [ ] **`SECURITY.md`** — the OWASP top-10 review checklist is M10.
- [ ] **Load test** — `tests/load/live-exam.js` (350 VUs) is M9/M10.
