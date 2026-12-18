# Changelog

Generated from the commit history by `pnpm changelog` (scripts/changelog.mjs).
The reasons behind each change are in DECISIONS.md, by D-number.

## v1.0.0 — 2026-12-18

The first release for Sandip University Junior College: everything from the
first commit (2026-12-08) to 2026-12-18, 119 commits.

Highlights: board-pattern question bank and paper engine (Q1–Q8, Science
and Commerce blueprints); the board-style exam screen with anti-cheating;
live exams for 300 students with a control room; Q7/Q8 checking; roadmaps
from their own sandboxed origin; student and batch analytics; English and
Marathi; Docker deployment on one VM with HTTPS, restic backups, health
checks and alerts; load and failure testing; Launch readiness; pilot
feedback; guides, the exam-day runbook and a privacy notice.

### Phase 2 — going live (G1–G8)

- G1: OWASP top-10 review and the launch-blocking fixes (D-132) (44b9c05, 2026-12-17)
- G1: configurable branding, About page, and the three missing super-admin screens (D-132) (3ab4fa9, 2026-12-17)
- G1: production seed and the admin:create CLI (D-132) (64de2c2, 2026-12-17)
- G1: Marathi review export and import (77699bf, 2026-12-17)
- G1: axe pass, e2e fixes, TODO for launch, D-132 (ab8e620, 2026-12-17)
- G2: production images, compose, Caddy, env checks, tuning, deploy.sh and the server guide (D-133) (6926c4f, 2026-12-17)
- G2: the node image needs worker/ for the queue names (1c6ccc6, 2026-12-17)
- G2: Redis health check needs a PONG, not just an exit code (c93e98a, 2026-12-18)
- G2: note what the arm64 smoke test could not cover (01f2c8a, 2026-12-18)
- G3: restic backups, off-server copies, restore, restore:verify and stale-backup alerts (D-134) (5409927, 2026-12-18)
- G4: health checks, resource watch, System page, request IDs, logs and the error table (D-135) (ebe5300, 2026-12-18)
- G5: load test from any PC, practice rush, failure drills, lab check and the report (D-136) (1ff2c06, 2026-12-18)
- G6: Launch readiness checklist and the ERP import check (D-139) (2144db2, 2026-12-18)
- G6: restore the readiness-score tests; launch checks move to their own file (ed20a88, 2026-12-18)
- G7: pilot feedback and the exam-day runbook (D-140) (b16320e, 2026-12-18)
- G8: guides, privacy notice, changelog and v1.0.0 (D-141) ((this release), 2026-12-18)

### Phase 1 — the platform (M0–M10)

- M0: Scaffold (1d37a72, 2026-12-08)
- fix(M0): match login screens to design (7b2115e, 2026-12-08)
- chore(M0): verify Docker compose stack (b3d302b, 2026-12-09)
- M1: data model and seed (fba0c7d, 2026-12-09)
- test(M1): prove Q6 assembles four pairs against five right items (861d2b0, 2026-12-09)
- M2: auth, sessions, RBAC, audit (1c57826, 2026-12-09)
- M3: students, batches, import, slips (093b021, 2026-12-09)
- M4: syllabus, content slots, uploads (42bd7b4, 2026-12-09)
- M5: question bank (da29f96, 2026-12-10)
- M6: paper engine and practice (db11b86, 2026-12-10)
- M7: board-style exam screen (d6c524b, 2026-12-10)
- M8: Q7/Q8 checking (fd4d564, 2026-12-10)
- M9.1: create a live exam (7ebdbf9, 2026-12-10)
- M9.2: the live-exam realtime server (8952337, 2026-12-11)
- M9.3: the student lobby (2983036, 2026-12-11)
- M9.4: the live-exam control room (45d74a4, 2026-12-11)
- M9.5: the live-exam e2e, the load test and the exam-day checklist (2a13c62, 2026-12-11)
- M10: analytics, dashboards, admin, deploy (40919bc, 2026-12-11)

### Roadmaps (M10A)

- R1a: read roadmap structure from the posters, not from OCR (69e4018, 2026-12-11)
- R2/R3: extract both posters into trees (559e9be, 2026-12-11)
- R1b: schema, storage, tiles and the ingest job (370c3a9, 2026-12-11)
- R4: faculty upload, review and publish (a5b193a, 2026-12-11)
- R5: the student's Syllabus Roadmap (ae0536e, 2026-12-11)
- R6: the chapter roadmaps (660e508, 2026-12-11)
- H1: remove the extracted-structure roadmaps and all progress tracking (e2708b4, 2026-12-11)
- H2: School › Class › Course › Subject above the chapters (0516a36, 2026-12-11)
- H3: serve uploaded roadmaps from an origin of their own (184c3d7, 2026-12-11)
- H4: read the concept list out of the posters' own structure (8a70492, 2026-12-11)
- H4: syllabus order for the List, and a test that pins the parenting (3509457, 2026-12-11)
- H4: read an uploaded bundle, and a zip fixture that exercises it (0f3a78d, 2026-12-11)
- H4: render an upload once, and watch the page while it loads (1368977, 2026-12-11)
- H4: a print-ready PDF, and credits that are the credits (2e458d4, 2026-12-11)
- H4: store a rendered roadmap, and the job that renders it (48bee50, 2026-12-11)
- H5: the student whiteboard, showing the poster as it was made (eb59435, 2026-12-11)
- H5: print what is on the whiteboard, on one sheet (0751680, 2026-12-11)
- roadmaps: a loopback APP_URL authorises any loopback origin (45329c3, 2026-12-11)
- H5: pinch, pan and a phone layout for the whiteboard (9c220b5, 2026-12-11)
- H5: the list fixes from the owner's review (4467084, 2026-12-12)
- H6: the faculty board, search into roadmaps, and a seeded syllabus (578e92d, 2026-12-12)
- M10A: close out — seeded syllabus, faculty guide, current notes (21577a3, 2026-12-12)
- M10A: a TODO that says what is actually true (11f7258, 2026-12-12)
- Roadmap pages: a zoom gesture zooms the roadmap, not the page (1c75110, 2026-12-12)
- Roadmap viewer: a jump strip that says where you are (ddde8d5, 2026-12-12)
- Roadmap viewer: All roadmaps is a button (29762b2, 2026-12-12)
- Roadmap index: a colour line and the board marks per chapter (a23aaf8, 2026-12-12)
- roadmap and notes ui update (a248439, 2026-12-18)

### Student experience v2

- practice: a chapter test builds its own match question (bb5505a, 2026-12-10)
- practice: a concept test on the card, and bookmarks per question (7f77c75, 2026-12-10)
- home: only offer a test-series paper you can actually sit (ee1d55e, 2026-12-11)
- note the two findings the H2 e2e runs turned up (bf69890, 2026-12-11)
- Student nav: one item for the roadmaps, not two (66aa6f2, 2026-12-12)
- v2 §0: remove the unread-notification badge from student Home (943ef7d, 2026-12-14)
- v2 §1: Home greeting, search pop-up and activity map; no Continue learning (7429411, 2026-12-14)
- v2 §2: sign out is red and asks first, for every role (f5ecff0, 2026-12-14)
- v2 §3: menu order and a three-tab Tests area (ff80dee, 2026-12-14)
- v2 §4: practice checked in the browser, one summary per session (61d1d61, 2026-12-14)
- v2 §5: join a live exam with a code, through the instructions (7590652, 2026-12-14)
- v2 §6: rebuild My progress (777ea46, 2026-12-14)
- v2 §7: pack submitted answers, retention, db:size (1d74f12, 2026-12-14)
- Practice: question counts per chapter and a 10/20/30 session size (D-125) (8f8ff43, 2026-12-16)
- Student Home redesign (D-121) (e44ca82, 2026-12-16)
- Home: fix the notes flash, two accessible names and the e2e races (f4b020f, 2026-12-16)

### Faculty, structure, papers and checking

- checking: group by bank question, not only by paper (14a5c15, 2026-12-10)
- live: hold a live exam's questions back from practice (2edf4ff, 2026-12-10)
- checking: batch the by-question queue's needs-a-mark pass (335eb43, 2026-12-11)
- Remove the per-concept mind map (2627bf1, 2026-12-12)
- Remove Bookmarks and Mistakes from the student side (dd4b06f, 2026-12-14)
- Faculty: one shared course switcher, no tab flicker (D-122) (a2ac78e, 2026-12-16)
- Faculty: remove Syllabus content; the syllabus comes from the roadmaps (D-123) (30e491c, 2026-12-16)
- Faculty: real delete at every level of Structure (D-124) (c1915d8, 2026-12-16)
- Faculty: Papers — model papers and PYQs per course (D-126) (5d50ec6, 2026-12-16)
- Integrity flags: fully responsive, Astryx only (D-128) (497be37, 2026-12-16)
- Faculty menu: the owner's ten items, in order (D-129) (ad07fa2, 2026-12-16)
- Faculty polish: selection count contrast, page heading spacing, structure delete for all (D-130) (2b8fd7c, 2026-12-16)
- Integrity flags back in the faculty menu; batch analytics redesigned (D-131) (8c32af1, 2026-12-17)

### Design: Astryx page templates (D-137)

- style: floor every control at 44px on a phone (spec §5.4) (953cb2e, 2026-12-09)
- style: give every screen its accent primary action (spec §5.4) (948022c, 2026-12-10)
- Polish: shared page frame and the student screens (D-120) (6c5f416, 2026-12-16)
- Polish: the board-style exam screen and result card (D-120) (b83bd30, 2026-12-16)
- Polish: the faculty screens (D-120) (05438ba, 2026-12-16)
- Polish: the super-admin screens (D-120) (9679929, 2026-12-16)
- Polish: drop the route-level loading skeletons (D-120) (0b30a25, 2026-12-16)
- Page headings: no extra gap between title and subtitle (3eb17f3, 2026-12-16)
- UI: student area on the Astryx page templates (D-137) (c342870, 2026-12-18)
- UI: faculty area on the Astryx page templates (D-137) (cad506c, 2026-12-18)

### Fixes, tests and housekeeping

- chore: add UI design reference and design rule in CLAUDE.md (b08c7fe, 2026-12-08)
- feat: add lucide-react icons to navigation (41212e7, 2026-12-08)
- docs: decisions — concept codes per version, Q6 pair items, lucide icons (6347cc8, 2026-12-09)
- docs(M1): db:reset verified, note that it needs a person (2f144cb, 2026-12-09)
- docs: add a Daily development section to the README (d80e2c9, 2026-12-09)
- fix(auth): make the per-address sign-in limit survive a NATed college (6dea0a5, 2026-12-09)
- docs: forbid piping a check command into tail or head (4f49c77, 2026-12-09)
- exam: a paper closes without the worker, and says when it is down (ecd7e17, 2026-12-10)
- e2e: wait on what an action was for, not on the button (a0449ed, 2026-12-11)
- e2e: let the subject-leak probe clean up after an interrupted run (04b2f91, 2026-12-11)
- chore: ignore the screenshot scratch folder (9c37c0b, 2026-12-12)
- D-106: the chapter mind map stays, confirmed (b40b4b9, 2026-12-12)
- e2e: the history probe is a timed paper, found on the score trend (f5c355f, 2026-12-14)
- Generated papers keep their question list as JSON, not PaperItem rows (f3abba8, 2026-12-14)
- upadte the design (a7b3c79, 2026-12-16)
- Track the custom mock builder page (ad98103, 2026-12-16)
- One shared back button on every page with a parent (D-127) (98ae674, 2026-12-16)
- Merge faculty-brief: the eight-item faculty brief (D-122–D-129) (2134cfa, 2026-12-16)
