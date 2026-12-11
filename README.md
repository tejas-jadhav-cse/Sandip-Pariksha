# HSC IT Practice LMS

Board-pattern practice and online exams for **Information Technology**, Std 11
and Std 12 (MSBSHSE) — built for **Sandip University Junior College, Nashik**.

Students practise on a replica of the board's online exam screen, with papers
generated from the official blueprint. Faculty import classes, upload notes and
question banks, run live exams for a whole class at once, and check the
hand-marked sections.

The complete product specification is [`CLAUDE.md`](CLAUDE.md). Choices it left
open are recorded in [`DECISIONS.md`](DECISIONS.md); anything deferred is in
[`TODO.md`](TODO.md).

## Status

| Milestone | What it adds                                                           | State    |
| --------- | ---------------------------------------------------------------------- | -------- |
| M0        | Scaffold: Next.js 15, Astryx, i18n, Docker, test harness               | **done** |
| M1        | Prisma schema, migrations, seed, blueprints                            | **done** |
| M2        | Auth: PRN sign-in, super-admin TOTP, sessions, RBAC, audit             | **done** |
| M3        | Students, batches, CSV/Excel import, passwords and printed login slips | **done** |
| M4        | Syllabus import and versions, blueprints, content slots, uploads       | **done** |
| M5        | Question bank: template, Excel import, editor, approval, coverage      | **done** |
| M6        | Paper engine, scoring, practice, custom mocks, bookmarks               | **done** |
| M7        | Board-style exam screen, integrity, submit, result, review             | **done** |
| M8        | Q7/Q8 checking: queue, one answer at a time, locks, re-check           | **done** |
| M9        | Live exams: lobby, control room, realtime, integrity feed, reports     | **done** |
| M10       | Analytics, dashboards, super-admin, deploy runbook                     | **done** |
| M10A      | Roadmaps: whiteboard viewer, faculty board, syllabus from the posters  | **done** |

Every screen in the build spec is built. What is **not** done is listed in
`TODO.md`, and two of M10's own acceptance items are still open: a
`docker compose -f docker/compose.prod.yml up -d` on a clean VM, and the
350-student load run on staging. Both need a machine that is not this one.

## Requirements

- Node 22 (`.nvmrc`)
- pnpm 12 — `npm i -g pnpm` (on Windows `corepack enable` needs an elevated shell)
- Docker Desktop / Docker Engine 27+

## Run it

### Everything in Docker

```bash
cp .env.example .env
docker compose up --build
```

The app is on <http://localhost:3000>, the realtime server on `:4000`.

## Daily development

This is the normal working mode: Postgres, Redis and object storage in Docker,
the app processes on your machine with fast refresh.

```powershell
docker compose -f docker/compose.infra.yml up -d
```

```powershell
pnpm install
```

```powershell
pnpm dev
```

`pnpm dev` serves <http://localhost:3000>. Add `pnpm realtime:dev` (Socket.IO on
`:4000`) and `pnpm worker:dev` (BullMQ) in their own terminals when you are
working on live exams or background jobs — nothing before M9 needs them.

This mode needs `.env` pointed at the published ports rather than the compose
service names:

```
DATABASE_URL=postgresql://lms:lms@localhost:5432/lms
REDIS_URL=redis://localhost:6379
S3_ENDPOINT=http://localhost:9000
```

Stop it with `docker compose -f docker/compose.infra.yml down`. The data
survives; `down -v` is what throws it away.

### Demo accounts

Seeded only when `SEED_SAMPLE=true`, which production never sets.

| Role               | Login                                     | Password                                             |
| ------------------ | ----------------------------------------- | ---------------------------------------------------- |
| Super admin        | `$SUPER_ADMIN_EMAIL` (at `/sa/login`)     | `$SUPER_ADMIN_INITIAL_PASSWORD`, then TOTP enrolment |
| Faculty            | `FAC-IT-007` — Prof. Meera Deshmukh       | `Faculty@123`                                        |
| Student (Science)  | `2026SUJC01234` — Aarav Patil, 12 Sci A   | `Kx7mP2qa`                                           |
| Student (Commerce) | `2026SUJC02234` — Isha Kulkarni, 12 Com A | `Kx7mP2qb`                                           |
| Student (Std 11)   | `2026SUJC03234` — Kabir Salunkhe          | `Kx7mP2qc`                                           |

Four more students per Std 12 stream are seeded across divisions A and B; their
passwords are in [`prisma/seed/demo-users.ts`](prisma/seed/demo-users.ts).

### Resetting the database

`pnpm db:seed` is idempotent, so re-running it after a schema or seed change is
usually enough. When you need a clean slate:

```powershell
pnpm db:reset
```

**Run this yourself.** It drops the database and everything in it, then replays
the migrations and re-seeds. Prisma's CLI refuses the command outright when it
detects an AI agent, so Claude cannot run it for you — it will ask. Never point
it at anything but a development database.

### Object storage

**SeaweedFS**, not MinIO — MinIO's community images were withdrawn from Docker
Hub and quay.io (DECISIONS.md D-19). It speaks the same S3 API, so only the
compose service changed. Its cluster UI is on <http://localhost:9333> and the
file browser on <http://localhost:8888>.

## Database

Postgres via Prisma. The schema is [`prisma/schema.prisma`](prisma/schema.prisma);
two departures from the spec's §7 are explained in DECISIONS.md (D-15 concept
codes per syllabus version, D-16 one bank item per match pair).

```bash
pnpm db:migrate          # create and apply a migration in development
pnpm db:deploy           # apply existing migrations (CI, containers)
pnpm db:seed             # idempotent — safe to re-run
pnpm db:reset            # DROPS the database, replays migrations, re-seeds
pnpm db:studio           # browse the data
pnpm blueprints:check    # prints both board blueprints and checks they total 80
```

`pnpm db:seed` always writes the standards, streams, the 2026-27 syllabus
version, both board blueprints and the super admin. It adds demo faculty,
students, batches and a sample question bank only when `SEED_SAMPLE=true`.
Every sample row carries `source: SAMPLE` and a `[Sample]` prefix, so
`DELETE FROM "Question" WHERE source = 'SAMPLE'` clears them.

The sign-ins it creates are listed under
[Daily development → Demo accounts](#demo-accounts), and `pnpm db:reset` is
described there too — it is run by a person, not by Claude.

## Importing a class

Faculty import students from the department's ERP export — there is no live ERP
integration (spec §13.5). The flow is **upload → check rows → confirm and issue
passwords**, and nothing is created until the last step.

```bash
pnpm templates:build     # writes templates/student-import-template.xlsx
```

The app serves the same template from `/api/templates/students`, built from the
same definition the importer validates against, so the file a teacher fills in
can never be a version behind the parser. Columns may be in any order, common
alternative headings are understood (`Name`, `Std`, `Div`, `Roll no`, `Parent
contact` …), and anything unrecognised is kept against the student rather than
dropped.

Passwords are stored only as an Argon2id hash, so **a slip cannot be
reprinted** — reprinting means resetting the password and printing the new one.
Between issuing and printing, the plain passwords live in Redis for fifteen
minutes under a one-time token that only the teacher who issued them can
download (DECISIONS.md D-29). Both formats come off the same screen: A4 login
slips, eight to a page, or a one-row-per-student credential list.

A student who mistypes their slip five times is locked out for fifteen minutes
(spec §16). **Unlock account** on the students screen clears that without
touching the password, so nobody has to reprint a slip mid-class. Every one of
these actions is written to the audit log.

## Uploading roadmaps

A roadmap is a one-page poster of a whole chapter — the drawing a teacher made
in Claude Design, shown to students exactly as it was made. The platform never
redraws it, re-lays it out or restyles it, and nothing is recorded about what a
student opens or reads (DECISIONS.md D-88). It also reads the chapter's concept
list off the poster, which is where the syllabus now comes from.

Faculty do all of this at **/f/roadmaps**.

### Exporting from Claude Design

Export the poster as a **single self-contained HTML file**. That is the default,
and it is the shape to prefer: the fonts and images are packed inside it, so
there is nothing to lose between your machine and the server.

If you export a folder instead, **zip the folder** and upload the zip. It must
contain an `index.html` at the top — if there are two pages and no
`index.html`, the upload is refused and names them, because guessing which one
is the poster is how the wrong page ends up in front of a class.

Three things are refused with a reason rather than accepted quietly:

- a file the page needs that is not in the zip, named exactly
  (`assets/poster.woff2`) — a poster missing its script renders as a blank
  white page and would otherwise go live looking like it worked;
- an entry whose path climbs out of its own folder;
- a folder called `_lms`, which is where the thumbnail and the PDFs are kept.

A poster that reaches out to the internet — a Google Fonts link, say — is
**accepted with a warning**. It will render for you and lose those fonts in
front of students, because the viewer does not let a roadmap call anywhere.
Re-export it with its files included.

### Uploading one, or the whole folder

The board has a row for every chapter plus the complete-syllabus map, whether
or not anything has been put up, so the chapters still missing a roadmap are
the ones you can see at a glance.

**Upload a folder of roadmaps** takes the lot at once and files each by its
name:

| File name                        | Goes to                                      |
| -------------------------------- | -------------------------------------------- |
| `XII-Sci-Ch3.html`               | Chapter 3                                    |
| `chapter-5.zip`                  | Chapter 5                                    |
| `Ch 2 roadmap.html`              | Chapter 2                                    |
| `XII-Sci-Complete-Syllabus.html` | the complete-syllabus map                    |
| `roadmap-final-v2.html`          | **nothing** — reported back for you to place |

A name it cannot read is never guessed at. A roadmap filed under the wrong
chapter says nothing about being wrong, and a student revising chapter 3 would
get chapter 5.

Rendering takes about five seconds per poster and happens in the background, so
the row says "Rendering" and the page needs a refresh to show it finished.
Start the worker (`pnpm worker:dev`, or the `worker` service in Docker) or
nothing will render at all.

### Replacing one

**Replace** on a row uploads a new revision. The one students are reading stays
up until the new one has rendered, and only then are the old files swept away
— so a replacement during a lesson cannot leave a class looking at a broken
page.

If the new file fails, **nothing changes for students**: they keep reading the
roadmap that was there, and the row says both things — _Live_ and _Last upload
failed_, with the reason. The one state that means a chapter has no roadmap is
_None yet_.

### Checking it before the class does

**Preview** opens the roadmap in the student's own viewer — the same
whiteboard, the same Map and List, deliberately, because a preview that shows
something else is not a preview. Drag to pan, scroll or pinch to zoom, **Width**
and **Fit** to get back.

### Seeding the syllabus from a roadmap

**Seed syllabus** reads the chapter's concept list off the poster and offers it
as topics and concepts. It shows you what it would change **before** it changes
anything:

- **New topics** and **New concepts** — what would be added;
- **Renamed** — a topic whose name the poster now words differently;
- **In the syllabus, not on this roadmap** — rows the new poster no longer
  mentions.

That last group is **left exactly as it is**. Those rows may carry questions
and a year of student answers, and removing them is a decision for a person,
not for a drawing. Nothing here ever deletes.

Running it again when nothing has changed says so and offers nothing: a diff
that keeps proposing the same rows would mean the writes were failing.

Two things the extractor leaves out on purpose, because they are not what
anybody is examined on: the bullet points under "Advantages", "Pros and cons"
and the like (the headings themselves stay), and a card that just repeats its
branch's name. The lists it produces for all seven posters are written down in
`fixtures/roadmaps/EXTRACTED-LISTS.md` — regenerate them with
`pnpm roadmaps:lists` and read the diff.

### What students get

Every roadmap appears at `/s/roadmap` for students of that course, in syllabus
order with the complete map first. On the whiteboard they can pan, zoom, search
it with Ctrl K, and read the concept list beside it. Searching from Home reaches
the posters too, and lands the view on the hit.

Three ways out of a roadmap, all of which keep the creators' credits on the
page: **Print this view** (what is on screen, one A4 sheet), **Print all** (the
whole poster across A4 landscape), and **Download PDF** (one tall page, right
for reading on a screen).

In development the viewer needs the roadmap origin running as well as the app:

```bash
pnpm roadmaps:dev
```

Without it the poster frame is empty. In Docker the `roadmaps` service covers
it.

## Loading the syllabus and its content

Nothing about the syllabus is hard-coded (spec §0.3). Chapters, topics and
concepts come from a spreadsheet the super admin imports at `/sa/syllabus`, one
row per concept (spec §13.1):

```bash
pnpm templates:build     # also writes templates/syllabus-template.xlsx
```

The import never touches what students see. It creates a **draft** version; the
tree is reviewed on screen, with every row that could not be placed and why;
and only **Activate** makes it live — which retires the version before it and
leaves old papers pointing at the syllabus they were written against. Codes are
built from the stream and the numbers (`SCI-3`, `SCI-3.2.1`), never typed, so a
code cannot be a typo.

Std 11 is seeded and importable but switched off: **Visible to students** on its
card is what opens it, and until then every learning page says "Coming soon"
(spec §1, §2.5). The same screen holds the blueprint — marks per chapter and
question type, adding up while you type, refusing to save a paper pattern that
does not come to 80.

Faculty fill the content slots at `/f/content`: three per chapter (mind map,
quick notes, practical) and two per concept (explanation, extra reading).
There is no per-concept mind map — the roadmap is the map now (DECISIONS.md
D-106). One file at a time, or a ZIP named after what each file belongs to
(spec §13.4):

```
SCI-3_chapter-notes.pdf   SCI-3.2.1_explanation.pdf   SCI-3.2.1_extra.pdf
```

Every file in the archive is reported, including the ones that could not be
placed and why — a silent skip is how a chapter turns up without its notes in
February. Uploading into a full slot keeps the old file as an earlier version
and inherits its published and download settings (DECISIONS.md D-38).

A PDF is then handed to the worker, which pulls its text into `extractedText`
for the coverage view and, in Phase 2, search. Run it with `pnpm worker:dev`.
The upload does not wait for it, and a file whose text never arrives shows as
"no text found" on the slot rather than failing.

### Who can read an uploaded file

Files are private. `/api/content/[id]` checks the session and the student's own
stream on **every** request, and streams the bytes itself rather than
redirecting to the object store (DECISIONS.md D-33). A draft is invisible to
students, another stream's file answers 404 rather than 403, and a signed-out
request answers 401.

**Allow download** is a courtesy, not a control: it decides whether the route
offers the file as an attachment. A browser's own PDF viewer has a save button
either way, and nothing served to a screen can stop a screenshot.

## Filling the question bank

`/f/questions` is where the eight board question types live. **Download
template** gives a workbook with one sheet per type — `Q1_FIB` through
`Q8_CODE` — a "Read me" sheet, and one filled example row on each, so the
columns are shown rather than described (spec §13.2):

```bash
pnpm templates:build     # also writes templates/question-bank-template.xlsx
```

Two things are deliberately not in the file. **Marks** are not a column: they
come from the stream's blueprint on every import and every save, because they
are the board's and not a teacher's (DECISIONS.md D-41). And **Q6 is one row
per pair** — the left item, its right item, and any spare right-column entries
— because a match pair is what a chapter supplies and what a mark is given for
(D-16). The engine assembles the printed Q6 from four of them.

Upload the workbook and nothing is created yet: the screen names every row it
cannot take, by sheet and by the row number Excel shows, with the reason in
words ("Correct names 1 letter; a MCQ2 question needs 2"). **Skip N rows and
import M** then creates the rest as **drafts**. A draft is invisible to
students; selecting rows and pressing **Approve** publishes them. Editing a
published question sends it back to review rather than changing what a class is
sitting with.

Pictures go in a ZIP beside the workbook, named as the body refers to them:

```
Question:  Name the tag used here.  ![](form-tag.png)
```

The side panel edits one question at a time and draws the student's view of it
as you type — the options lettered and in order, the selection limit for Q4 and
Q5, the code box for Q8. The card above the table, **What a paper could be
built from**, counts approved questions against each blueprint cell: a chapter
with plenty of Q1 and no Q4 cannot make a paper, and a chapter total would hide
that.

Answer keys, accepted answers, model answers, marking points and explanations
never leave the server for a student's screen. Everything student-facing is
built with `lib/questions/serialize.ts`, and `tests/unit/question-serialize.test.ts`
asserts it field by field (spec §8.3).

## Practising

A student practises in two places, and they are different things.

`/s/syllabus/<chapter>?concept=<code>` carries a **quick test**: five objective
questions on that one concept, marked one at a time with the answer and the
explanation shown straight after. It starts on a button, because drawing five
questions creates a real attempt and reading an explanation should not leave a
half-finished test in the records.

`/s/practice` is the rest. **Practice** lists a chapter test per chapter (Q1–Q6
of that chapter, in board proportion, untimed) and a **My mistakes** run of
everything the student last got wrong. **Full mocks** builds the whole
board-pattern paper. **Custom mock** is the builder: tick chapters and the
aside recalculates marks, minutes and the per-section question mix as you go.
Model papers, PYQs and test series are faculty-built and arrive in M9; their
tabs say so rather than hiding.

Nothing is generated in advance. A paper is drawn when Start is pressed,
least-seen-first, so a student's fourth mock is mostly questions they have not
met. If a blueprint cell cannot be filled the paper is refused and the screen
names the cell — "SCI-4 Q1 still need more questions" — because a board-pattern
paper that is quietly 74 marks teaches the wrong exam.

The engine is pure and lives in `lib/engine`: `paper.ts` generates, `view.ts`
derives the display order from the attempt's seed (nothing about the order is
stored) and maps a student's "second option" back to the bank's index, and
`score.ts` holds the board's answer rules. `lib/attempts` is the database side.

The timed kinds — full and custom mocks — open at `/s/exam/<attemptId>`, which
is a placeholder until M7 builds the board-style screen.

### Scoring rules a teacher can change

Spec §9.2 leaves two questions open against the current board scheme, so both
are settings rather than code:

| Setting                                   | Default           | What it decides                                         |
| ----------------------------------------- | ----------------- | ------------------------------------------------------- |
| `scoring.mcqWrongOptionZeroes`            | `true`            | A wrong option in Q4/Q5 scores the whole question zero  |
| `scoring.mcqPartialCredit`                | `true`            | One mark per correct option, rather than all-or-nothing |
| `scoring.q7Counted`                       | `FIRST_ATTEMPTED` | Which five of eight Q7 answers count                    |
| `normalisation.ignoreTrailingPunctuation` | `true`            | Strips a trailing full stop — never from `.jpg`         |

Q1 answers are compared by the board's own rules (spec §2.2): case and spacing
do not matter, `alt + p` and `alt+p` are the same, `< form >` is `<form>`. An
abbreviation is **not** accepted unless a teacher added it to the question's
accepted answers, and "six" is not 6 — marking those right would teach a habit
the board fails students for.

## Sitting a paper

A full or custom mock opens at `/s/exam/<attemptId>` in the board-style exam
screen: top bar with the subject, the student's name and PRN and a timer that
turns red under five minutes; Q1–Q8 section tabs with answered counts; the
question panel with a control per type; and the palette on the right with the
five statuses the board uses — answered green, not answered red, not visited
grey, marked purple, answered-and-marked purple with a green ring. Those five
colours are the only raw hex in the application (spec §10.3); they live with
every other exam measurement in `components/exam/layout.ts`.

Before it opens, an instructions page reproduces the board's answer-writing
rules word for word, because those are exactly what the auto-marking enforces.
Start enters full screen.

Below 1024 × 768, or on a touch-primary device, the route shows "Open this
exam on a desktop" instead. The HSC IT theory paper is taken on a desktop in
the board's own software, so practising it on a phone would be practice for
the wrong thing. The learning and practice pages stay responsive.

**Answers are never only in the page.** Each one is written to IndexedDB,
posted after an 800 ms debounce, swept every ten seconds, and dropped locally
only once the server has it. A reconnect flushes the buffer; so does the next
load of the same attempt.

**The paper ends four ways**, and only one of them needs a browser:

1. the student presses Submit;
2. their countdown reaches zero and the page submits;
3. a BullMQ job fires at the deadline;
4. **anything at all touches the attempt more than 30 s past its deadline** —
   opening the paper, a save, an integrity event, loading the result — and it
   is submitted with `TIMER` before the request is answered.

The fourth needs nothing running but the web process, so a paper closes even
with no worker, no Redis and no browser (D-55). The worker also sweeps every
sixty seconds straight against `Attempt`, which catches a job that was lost
rather than merely late. All four racing costs one submission: `finishAttempt`
refuses an attempt that is not in progress.

Start the worker anyway — `pnpm worker`, or the `worker` service in Docker.
Without it papers close only when someone touches them, and uploaded PDFs are
not read for search. It writes a Redis heartbeat; `/api/health` reports it,
and every `/f` screen shows a red banner when it is missing (D-56). The
pre-exam checklist is at the end of `TODO.md`.

### Anti-cheating, and what it cannot do

Per paper, off by default (`Paper.settings.integrity`). A practice mock at
home watches nothing; a live exam turns it on always. Where it is on:
forced full screen, tab and window switches, blocked copy/paste/context menu,
blocked dev-tools shortcuts, and a dev-tools size heuristic. Leaving the paper
and opening dev tools count as warnings; a reflexive Ctrl-C is recorded but
does not. At the limit (default 3) the paper is submitted.

The browser reports; the server decides. The count lives in `IntegrityEvent`
and the auto-submit is the server's call, so a page edited to stop sending
events gains nothing — the deadline job still fires.

Be honest with the college about the limit: **a browser cannot stop dev tools,
a screenshot, or a phone on the desk.** This raises the cost of casual
cheating and leaves a teacher a record. Safe Exam Browser enforcement
(`lockdownRequired`) is Phase 2 and is the only thing that changes that.

## Running a live exam

A live exam is the one thing here with no second chance: three hundred
students, one clock, and a teacher who cannot stop to debug. Everything below
is the checklist, and the first two items are the ones that have actually
gone wrong.

### Before the day

- [ ] **The worker is running.** `pnpm worker:start`. It closes a paper whose
      browser was shut, and builds PDFs. The control room shows a red banner
      when it is not — believe the banner.
- [ ] **The realtime server is running.** `pnpm realtime:start`, answering on
      `/rt/health`. Without it the lobby never fills and nothing a teacher
      presses reaches a screen.
- [ ] **Caddy routes `/rt/*` to it with a websocket upgrade.** In production
      this is the whole protocol; a reverse proxy that strips the upgrade
      header fails silently and looks like students not turning up.
- [ ] **Load-tested on staging at the real class size.**
      `node tests/load/staging-check.mjs https://staging.example.edu` — see below.
- [ ] **A dry run with one class (about 40) on the actual lab PCs.** Browser
      versions and screen sizes in a lab are not what anybody assumes.
- [ ] Paper built and published, questions reserved if the paper was uploaded
      (they are, by default — see D-62).
- [ ] Batches on the exam are the ones sitting it. A student not in them
      cannot join, and cannot be let in once it starts.

### On the day

1. Open `/f/live/<id>` and leave it open. The lobby opens by itself when the
   first student arrives.
2. Watch **Present** against **Allowed**. Chase the absentees _now_: once the
   exam starts there is no late entry and no override.
3. Press **Start exam for N present**. Every screen turns over together.
4. Watch the integrity feed and the **Needs attention** filter. Per student you
   can give five more minutes, submit their paper, or remove them with a
   reason.
5. Power cut: **Pause for all** stops every clock and **Resume** gives the time
   back.
6. **End exam for all** closes anything still open. Q1–Q6 is scored at once;
   Q7 and Q8 go to the checking queue.
7. Export the report (Excel or PDF): results, absentees and integrity in one
   file. Decide whether to release the paper's reserved questions to the
   practice bank — the default is to keep them.

### The load test

```powershell
VUS=100 MINUTES=10 node tests/load/live-exam.mjs
```

It creates its own batch, students, paper and exam, runs them through a whole
exam, prints the numbers and removes everything. Three budgets from spec §16:
save p95 under 500 ms, start broadcast under 2 s, zero failed saves.

Run it against a **production build**, not `pnpm dev`. The same run, 100
students for ten minutes, measured on one laptop:

|                     | `pnpm dev` | production build |
| ------------------- | ---------- | ---------------- |
| save p50            | 190 ms     | 29 ms            |
| save p95            | 1225 ms    | **53 ms**        |
| save p99            | 2639 ms    | 90 ms            |
| start broadcast p95 | 830 ms     | 1043 ms          |
| failed saves        | 0          | 0                |

The dev server compiles on demand in one process, so it fails the 500 ms
budget by a factor of twenty while production clears it by a factor of ten.
A failure on `pnpm dev` says nothing about the hall.

```powershell
NEXT_DIST_DIR=.next-build pnpm build
```

```powershell
NEXT_DIST_DIR=.next-build APP_URL=http://127.0.0.1:3100 pnpm start --port 3100
```

```powershell
node tests/load/staging-check.mjs http://127.0.0.1:3100 350 10
```

`staging-check.mjs` is the same test with the arguments the checklist wants:
URL, students, minutes. It exits non-zero when a budget fails, so it can gate
a deploy.

## Checking Q7 and Q8

Q1–Q6 are marked the moment a paper is submitted. The other twenty marks are
a person's, and until somebody gives them the student has no total out of
eighty — so `/f/checking` is where that work lives, and a summary of it sits
on the faculty dashboard.

By question is the default: one bank question, every answer to it across
every paper it turned up in, filterable by stream, batch, paper kind and
date. That is the grouping that joins up students whose generated mocks are
each their own paper, and the one where a mark scheme becomes consistent —
the model answer stays on screen while twenty answers go past it (D-61).

By paper is the second tab and the right one for a faculty-built paper.
The queue lists papers, and inside each one its questions with how many
answers are left. A teacher picks up "Q7.3" and marks it across the class:
marking the same question twenty-four times in a row is how a mark scheme
stays consistent, and the screen shows one answer at a time for the same
reason. **Names are hidden by default** — not for secrecy, but so the same
answer gets the same mark whoever wrote it.

Marks are 0 to 2 in halves for Q7 and 0 to 5 for Q8. Digits give marks and
Enter saves, so a teacher with three hundred answers never needs the mouse.
The keyword chips beside an answer are a reading aid matched against the
marking points and nothing more; the screen says so.

**"N left" means N answers somebody must read.** A sixth Q7 answer cannot
count however it is marked (five of eight), so nobody is asked for it. Both
Q8 options do, because the better of the two is not decided until both have a
mark (D-58). When the last of those lands, the student's `scoreTotal` is
released and they are notified.

Two teachers can split a paper. Opening an answer takes a Redis lock on it for
five idle minutes, and the queue skips what somebody else holds.

A mark that has already been given is changed through **Review**, which asks
for a reason. The reason goes on the audit record and to the student.

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm test        # vitest — unit
pnpm test:e2e    # playwright — needs `pnpm exec playwright install chromium` once
pnpm build
```

All five must pass before a milestone is committed.

Do not run `pnpm build` while `pnpm dev` is up: both write to `.next`, and the
dev server then serves a half-replaced manifest — every page 500s and every
server action id is unknown, which looks like a broken app and is not. Build
into its own directory instead:

```powershell
NEXT_DIST_DIR=.next-build pnpm build
```

The same applies to `pnpm test:e2e`, which starts its own dev server unless
`E2E_BASE_URL` points it at one that is already running.

**The dev server grows while the full suite runs**, to four or five gigabytes
over about fifteen minutes, and on a machine with other things open it can be
killed partway through. That shows up as `ERR_CONNECTION_REFUSED` or
`ECONNRESET` in whichever spec was unlucky — not as a failed assertion. If a
run fails that way, restart the server and re-run the named spec before
believing it: it is the server, not the test. Running the suite against a
production build avoids it entirely.

## Layout

```
app/           Next.js routes — (auth) sign-in, /s student, /f faculty, /sa super admin
components/    shared UI built on Astryx; components/exam is the board-style screen (M7)
lib/           env, redis, s3, i18n, logger; lib/engine is the pure paper engine
               (generate, shuffle, score) and lib/attempts is its database side
realtime/      Socket.IO server for live exams (M9)
worker/        BullMQ workers: imports, PDF text, slips, auto-submit, analytics,
               roadmap ingest (opens a real browser — see docker/Dockerfile.worker)
prisma/        schema, migrations, seed (M1)
messages/      en.json / mr.json — UI strings only, never content
templates/     generated .xlsx upload templates (pnpm templates:build)
docker/        Dockerfiles, Caddyfile, infra and production compose files
tests/         unit (vitest), e2e (playwright), load (k6, M10)
```

## Design system

UI is built from [Astryx](https://www.npmjs.com/package/@astryxdesign/core)
components on the Neutral theme. Before using a component, read its props:

```bash
pnpm exec astryx component Button
pnpm exec astryx docs tokens
```

Rules: Astryx components for every standard control; CSS Modules over Astryx
tokens for custom layout; no raw hex colours outside the exam palette
(`CLAUDE.md` §10.3); no Tailwind; no StyleX in app code (see DECISIONS.md D-03).

## UI reference

`design/` holds all 23 approved screens from the Claude Design canvas as
`.dc.html` files, plus `design/README.md` mapping each to its route and
milestone. It is **read-only reference** — rebuild each screen with real Astryx
components; never copy the markup (`<x-dc>`, `<sc-for>`, `{{…}}` and
`support.js` are the design tool's template syntax).

After building a screen, compare it against the canvas at both widths:

```bash
pnpm dev                                  # in one terminal
pnpm design:shots -- /login /sa/login     # writes .design-shots/*.png
```

Screens are captured at 1440 and 390 wide, matching `design/canvas.json`.

## Language

The interface switches English ↔ Marathi. **Content is never translated** —
syllabus names, questions, model answers and exam papers stay in English,
because the board exam is in English. Add a key to `messages/en.json` first,
then `messages/mr.json`; a unit test fails if the two drift apart.

## Deployment

One Linux VM runs everything: 8 vCPU, 16 GB RAM, 200 GB SSD serves about a
thousand students including two 300-student live exams (spec §19). Caddy
terminates HTTPS, proxies `/rt/*` to the realtime server with the websocket
upgrade intact, and everything else to the web app. Nothing but Caddy
publishes a port.

### First deploy on a fresh VM

Install Docker Engine and the compose plugin, point your DNS A record at the
VM, then:

```powershell
git clone <repo> /opt/it-practice && cd /opt/it-practice
```

```powershell
cp .env.example .env
```

Fill in `.env`. Six values have no safe default and the stack will not work
without them:

| Variable                                             | What it is                                                 |
| ---------------------------------------------------- | ---------------------------------------------------------- |
| `APP_DOMAIN`                                         | the hostname Caddy gets a certificate for                  |
| `APP_URL` / `REALTIME_URL`                           | `https://<domain>` and `wss://<domain>/rt`                 |
| `POSTGRES_PASSWORD`                                  | the database password                                      |
| `SESSION_SECRET`                                     | 32+ random bytes; rotating it signs everybody out          |
| `TRUSTED_PROXY_SECRET`                               | shared with Caddy so the app can believe `X-Forwarded-For` |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY`                    | the storage credentials                                    |
| `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_INITIAL_PASSWORD` | the first account                                          |

```powershell
docker compose -f docker/compose.prod.yml up -d --build
```

The first build pulls Microsoft's Playwright image for the `worker` service —
roughly 2 GB, and only once. The worker opens a real browser to read an
uploaded roadmap, which also means it wants a gigabyte of `/dev/shm` and a 2 GB
ceiling; both are set in the compose file, and lowering them makes Chromium die
part-way through a tall poster with no useful message (DECISIONS.md D-94).

```powershell
docker compose -f docker/compose.prod.yml exec web node_modules/.bin/prisma migrate deploy
```

```powershell
docker compose -f docker/compose.prod.yml exec web node_modules/.bin/tsx prisma/seed.ts
```

The seed creates the super admin from `.env` and the standards, streams and
blueprints. It does **not** create demo students outside development. Sign in
at `https://<domain>/sa/login`, set up the authenticator, then change
`SUPER_ADMIN_INITIAL_PASSWORD` in `.env` to something you have not typed into
a terminal.

Last, check the stack agrees with you:

```powershell
curl -fsS https://<domain>/api/health && curl -fsS https://<domain>/rt/health
```

### Updating

```powershell
git pull && docker compose -f docker/compose.prod.yml up -d --build
```

```powershell
docker compose -f docker/compose.prod.yml exec web node_modules/.bin/prisma migrate deploy
```

Migrations run forward only and are additive; none of them drops a column.
Take a backup first anyway — `/sa/backups` → **Back up now**, then wait for
the timestamp to move. **Never update during an exam.** A rebuild restarts the
realtime server, and every student in the hall reconnects at once.

### Backups

The `backup` container takes a `pg_dump` and a tar of the uploads every night
at 02:00 IST (`BACKUP_AT` in `.env`), keeps 30 days, and writes into the
`backups` volume. `/sa/backups` lists what is there, shows when the last one
finished, and turns red when nothing has been written for a day and a half.

Copy them off the VM. A backup on the same disk as the database is not a
backup:

```powershell
rsync -az --delete <vm>:/var/lib/docker/volumes/hsc-it-lms-prod_backups/_data/ /srv/it-practice-backups/
```

### Restoring a backup

With the services stopped, so nothing writes while the database is being
replaced. This is run on the server; there is deliberately no button for it.

```powershell
docker compose -f docker/compose.prod.yml stop web realtime worker backup
```

```powershell
docker compose -f docker/compose.prod.yml exec -T postgres sh -c 'gunzip -c /backups/db-YYYYMMDD-HHMMSS.sql.gz | psql -U lms -d lms'
```

The dump is taken with `--clean --if-exists`, so it drops and recreates every
object as it goes; the database does not need to be empty first.

Then the uploads, if they are being restored too:

```powershell
docker compose -f docker/compose.prod.yml run --rm -v hsc-it-lms-prod_storage-data:/restore backup sh -c 'tar -xzf /backups/uploads-YYYYMMDD-HHMMSS.tar.gz -C /restore'
```

```powershell
docker compose -f docker/compose.prod.yml start web realtime worker backup
```

Check `/sa/health` before telling anybody it is back: four services up, and
the counts where you expect them.

### Moving to the college's own servers

The whole system is the database, the uploads and `.env`. Nothing else is
state.

1. Take a fresh backup on the old VM and copy both files to the new one.
2. Bring up the new host through **First deploy** above, but **stop before the
   seed** — the restore brings the accounts with it.
3. Restore both files through **Restoring a backup**.
4. Run `prisma migrate deploy` again: the dump carries the schema it was taken
   with, which may be older than the code you just deployed.
5. Sign in as the super admin and check `/sa/health`.
6. Only now switch DNS. Lower the TTL to 300 seconds a day beforehand so the
   change takes minutes rather than hours.
7. Keep the old VM running, untouched, for a week.

Do the move in a holiday week, never within a fortnight of a board exam.
