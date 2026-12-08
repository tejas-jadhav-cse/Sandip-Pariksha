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

| Milestone | What it adds                                                              | State    |
| --------- | ------------------------------------------------------------------------- | -------- |
| M0        | Scaffold: Next.js 15, Astryx, i18n, Docker, test harness                  | **done** |
| M1        | Prisma schema, migrations, seed, blueprints                               | **done** |
| M2        | Auth: PRN sign-in, super-admin TOTP, sessions, RBAC, audit                | **done** |
| M3        | Students, batches, CSV/Excel import, passwords and printed login slips    | **done** |
| M4–M10    | Syllabus, questions, papers, exam screen, checking, live exams, analytics | planned  |

Real UI so far: the sign-in screens, `/f/students`, `/f/batches` and
`/sa/faculty`. Every other route renders a labelled placeholder so the
navigation is walkable end to end.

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

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm test        # vitest — unit
pnpm test:e2e    # playwright — needs `pnpm exec playwright install chromium` once
pnpm build
```

All four must pass before a milestone is committed.

## Layout

```
app/           Next.js routes — (auth) sign-in, /s student, /f faculty, /sa super admin
components/    shared UI built on Astryx; components/exam is the board-style screen (M7)
lib/           env, redis, s3, i18n, logger — and from M6 the pure engine in lib/engine
realtime/      Socket.IO server for live exams (M9)
worker/        BullMQ workers: imports, PDF text, slips, auto-submit, analytics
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

Production runs on one Linux VM with `docker/compose.prod.yml` (Caddy terminates
HTTPS and proxies `/rt/*` to the realtime server). The backup container, the
migration runbook for moving to the college's own servers, and the pre-exam load
test are added in M10.
