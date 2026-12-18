# Running the load test on the real server

Phase 2 G5. Before the first live exam, and before any exam bigger than the
last one tested, prove that the server holds **350 students writing at once**
and **300 starting practice together**. It takes about 45 minutes. Do it
outside class hours. Then fill in [load-test-report.md](load-test-report.md)
and send it back.

## What runs where

| Tool | Runs on | Does |
| --- | --- | --- |
| `scripts/load/fixture.mjs` | the server (it needs the database) | Makes the test batch, 350 students `LOADVU0000…`, a teacher `LOADFAC-01`, a paper and an exam `qqq-test-run`; later removes all of it |
| `scripts/load/server-stats.sh` | the server | Samples CPU, memory and database connections every 5 s; prints the peaks |
| `scripts/load/live-exam.mjs` | **another PC** | 350 students: sign in through the real form, instructions, lobby, synchronised start, autosave every 5 s, random reconnects, submit |
| `scripts/load/practice-rush.mjs` | **another PC** | 300 students within a minute: sign in, home, Practice, a practice session, a roadmap |

The generators run on another PC because a 2-vCPU server driving 350
simulated browsers *and* serving them would measure itself. Use a laptop on
the **college network**, so the test also goes through the college's
internet connection and the firewall, like the lab PCs. It needs Node 22 and
this repository (`pnpm install`).

## The steps

**1.** Take a backup first: `/sa/backups` → **Back up now**, and wait for it to
finish. Then, **on the server**, make the test accounts:

```bash
cd /srv/sujc-lms
scripts/dc.sh run --rm worker node scripts/load/fixture.mjs setup --students 350
```

Copy the two passwords it prints (`LOAD_PASSWORD`, `LOAD_FACULTY_PASSWORD`).
They are only for these accounts, which are deleted at step 6.

**2. On the server**, in a second terminal, start sampling:

```bash
scripts/load/server-stats.sh --out ~/load-stats.csv
```

**3. On the PC**: the live exam (about 15 minutes with sign-in and submit).

```powershell
$env:LOAD_PASSWORD="<from step 1>"; $env:LOAD_FACULTY_PASSWORD="<from step 1>"
```

```powershell
node scripts/load/live-exam.mjs --url https://APP_DOMAIN --students 350 --minutes 10 --out live-exam.json
```

While it runs, open **System health** (`/sa/system`) and the teacher's
control room for *Load test exam* as `LOADFAC-01`. Both should keep up.

**4. On the PC**: the practice rush (about 3 minutes).

```powershell
node scripts/load/practice-rush.mjs --url https://APP_DOMAIN --students 300 --out practice-rush.json
```

**5. On the server**: stop the sampler with **Ctrl+C**. It prints the peaks.

**6. On the server**: remove everything the test made.

```bash
scripts/dc.sh run --rm worker node scripts/load/fixture.mjs cleanup
```

It should say *Removed 351 load-test accounts, 1 exam, 1 batch*.
`fixture.mjs status` shows `{"students":0,…}` afterwards.

## What "passing" means

The generators print **PASS** or **FAIL** per budget and exit non-zero on
any FAIL.

| Measure | Budget | From |
| --- | --- | --- |
| Save p95 | under 500 ms | spec §16 |
| Save p99 | reported (no budget) | |
| Failed saves | **0**, not one failure even on the first try | spec §16 |
| Answers lost | **0** | spec §16 "zero answer loss" |
| Start broadcast p95 | under 2 s | spec §16 |
| Papers submitted | **350/350** | Phase 2 G5 |
| Practice and roadmap pages p95 | under 2 s | spec §16 "page loads < 2 s" |
| Sign-in p95 | reported | Argon2id is deliberately slow; 350 sign-ins over a minute is the real worry |
| Peak CPU, memory, DB connections | reported | must stay inside docs/deploy/tuning.md (Postgres `max_connections` 80) |

## If the generator cannot run from another PC

Run it on the server, inside the internal network, against the services
directly. The numbers are then pessimistic, because the server also runs the
generator, but the pass/fail on lost answers and submitted papers still
holds:

```bash
scripts/dc.sh run --rm -e LOAD_PASSWORD=… -e LOAD_FACULTY_PASSWORD=… worker \
  node scripts/load/live-exam.mjs --url http://web:3000 --rt-url http://realtime:4000 --students 350 --minutes 10
```

## Options worth knowing

| Option | Default | Use |
| --- | --- | --- |
| `--students` | 350 / 300 | a smaller first run (50) to check the setup |
| `--minutes` | 10 | how long everyone writes |
| `--save-every` | 5 | seconds between saves per student (the screen saves 0.8 s after each change, and every 10 s) |
| `--ramp` | 60 | seconds over which everyone signs in |
| `--reconnect` | 0.1 | share of students whose socket drops once and comes back |
| `--cut` | 0 | seconds the first student is offline (failure drill 4) |
| `--drill` | off | during a failure drill: judge by lost answers, not first-try failures |
| `--out` | — | write the numbers as JSON for the report |

On a developer's machine, `VUS=100 MINUTES=2 node tests/load/live-exam.mjs`
runs the fixture and the generator together against `localhost`.
