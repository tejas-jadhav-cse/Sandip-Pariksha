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

| Milestone | What it adds                                                                              | State    |
| --------- | ----------------------------------------------------------------------------------------- | -------- |
| M0        | Scaffold: Next.js 15, Astryx, i18n, Docker, test harness                                  | **done** |
| M1        | Prisma schema, migrations, seed, blueprints                                               | **done** |
| M2–M10    | Auth, students, syllabus, questions, papers, exam screen, checking, live exams, analytics | planned  |

Only the sign-in screens are real UI so far. Every other route renders a
labelled placeholder so the navigation is walkable end to end.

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

### Day to day (faster)

Infrastructure in Docker, the app processes on your machine with fast refresh:

```bash
docker compose -f docker/compose.infra.yml up -d
pnpm install
pnpm dev            # http://localhost:3000
pnpm realtime:dev   # Socket.IO, :4000
pnpm worker:dev     # BullMQ
```

For this mode point `.env` at the published ports:

```
DATABASE_URL=postgresql://lms:lms@localhost:5432/lms
REDIS_URL=redis://localhost:6379
S3_ENDPOINT=http://localhost:9000
```

Object storage is **SeaweedFS**, not MinIO — MinIO's community images were
withdrawn from Docker Hub and quay.io (DECISIONS.md D-19). It speaks the same S3
API, so only the compose service changed. Its cluster UI is on
<http://localhost:9333> and the file browser on <http://localhost:8888>.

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

### Demo accounts

Development only, seeded when `SEED_SAMPLE=true`.

| Role               | Login                                     | Password                                             |
| ------------------ | ----------------------------------------- | ---------------------------------------------------- |
| Super admin        | `$SUPER_ADMIN_EMAIL` (at `/sa/login`)     | `$SUPER_ADMIN_INITIAL_PASSWORD`, then TOTP enrolment |
| Faculty            | `FAC-IT-007` — Prof. Meera Deshmukh       | `Faculty@123`                                        |
| Student (Science)  | `2026SUJC01234` — Aarav Patil, 12 Sci A   | `Kx7mP2qa`                                           |
| Student (Commerce) | `2026SUJC02234` — Isha Kulkarni, 12 Com A | `Kx7mP2qb`                                           |
| Student (Std 11)   | `2026SUJC03234` — Kabir Salunkhe          | `Kx7mP2qc`                                           |

Four more students per Std 12 stream are seeded across divisions A and B; their
passwords are in [`prisma/seed/demo-users.ts`](prisma/seed/demo-users.ts).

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
