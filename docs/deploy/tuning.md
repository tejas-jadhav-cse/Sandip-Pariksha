# Tuning for one small VM (2 vCPU, 12 GB)

Phase 2 §G2.5. Every number in `docker/compose.prod.yml` is here with the
reason for it. The target is the smaller of the two candidate machines: the
Oracle Cloud Always Free Arm VM (2 OCPU, 12 GB, 200 GB disk). A college server
with more is fine; change nothing until monitoring (G4) says a limit is being
reached.

The load the numbers are sized for: **350 students in one live exam**, saving
every few seconds and sending a heartbeat every 5 s, plus a few hundred more
using practice and roadmaps.

## Memory budget

Docker enforces each limit; a service that goes over is restarted rather than
taking the whole VM down with it.

| Service  | Limit    | Inside it                                                     |
| -------- | -------- | ------------------------------------------------------------- |
| postgres | 2.5 GB   | 768 MB shared buffers, per-query work memory, autovacuum      |
| worker   | 2.25 GB  | Node (512 MB heap) + one Chromium + 512 MB shared memory      |
| web      | 1.5 GB   | Node, 1 GB heap                                               |
| storage  | 1 GB     | SeaweedFS master, volume, filer and S3 gateway                |
| realtime | 768 MB   | Node, 512 MB heap; 350 sockets are about 100 MB               |
| redis    | 512 MB   | 384 MB data ceiling                                           |
| backup   | 768 MB   | `pg_dump`, rclone and restic                                  |
| caddy    | 256 MB   | TLS for two hosts                                             |
| roadmaps | 256 MB   | Node, 192 MB heap; streams files, holds nothing               |
| **Sum**  | **9.75 GB** | **2.25 GB left** for the kernel, Docker and the file cache |

The 2.25 GB that is left is not waste: Postgres reads through the operating
system's file cache, and so does SeaweedFS.

## Postgres

| Setting                         | Value  | Why                                                                                       |
| ------------------------------- | ------ | ----------------------------------------------------------------------------------------- |
| `shared_buffers`                | 768 MB | About 30 % of Postgres's own 2.5 GB. The whole database is a few hundred MB in year one (`pnpm db:size`), so it all stays in memory. |
| `effective_cache_size`          | 4 GB   | A planner hint, not an allocation: shared buffers plus the file cache it can expect.      |
| `work_mem`                      | 8 MB   | Per sort or hash, per query. 35 connections × 2 sorts × 8 MB = 560 MB at the very worst. The analytics queries are the only big sorts. |
| `maintenance_work_mem`          | 256 MB | Vacuum and index builds during migrations finish sooner; one at a time.                   |
| `max_connections`               | 80     | The pools below add up to 35. Plus `deploy.sh`'s migration, the backup and a `psql` session, ~40. 80 leaves room for a second web replica later without a restart. Each idle connection costs ~10 MB, so not 200. |
| `random_page_cost`              | 1.1    | SSD/NVMe storage (both Oracle and modern college servers); the default 4.0 assumes spinning disks. |
| `effective_io_concurrency`      | 200    | Same reason.                                                                              |
| `max_parallel_workers_per_gather` | 1    | Two vCPUs: a query that takes both starves the save requests during an exam.             |
| `log_min_duration_statement`    | 500 ms | Anything slower than the save budget (spec §16) is written to the log.                    |

## Connection pools (Prisma `connection_limit`)

Set per service in the `DATABASE_URL` that compose builds.

| Service  | Pool | Why                                                                                                    |
| -------- | ---- | ------------------------------------------------------------------------------------------------------ |
| web      | 20   | 350 students saving every 10 s is 35 saves/s; at ~50 ms each that is under 2 busy connections on average. 20 absorbs the burst when a whole hall submits in the same minute, plus page loads. |
| realtime | 10   | Lobby joins, starting an exam (creates 350 attempts), heartbeats written in batches.                   |
| worker   | 5    | 4 concurrent jobs + its heartbeat.                                                                     |
| roadmaps | 0    | It has no database (and no database password).                                                        |

`pool_timeout` is 20–30 s: a request waits that long for a free connection
before failing, rather than failing at once in a burst.

## Node heap (`--max-old-space-size`)

About two thirds of each container's limit, leaving the rest for buffers,
native modules (Argon2, sharp, Prisma's engine) and the stack. A heap that is
allowed to grow to the container limit is killed by Docker instead of
collecting garbage.

| Service  | Heap    | Limit   |
| -------- | ------- | ------- |
| web      | 1024 MB | 1.5 GB  |
| realtime | 512 MB  | 768 MB  |
| worker   | 512 MB  | 2.25 GB (Chromium runs as its own process outside the Node heap) |
| roadmaps | 192 MB  | 256 MB  |

## Worker

| Setting                     | Value | Why                                                                                   |
| --------------------------- | ----- | ------------------------------------------------------------------------------------- |
| Roadmap ingest concurrency  | 1     | One Chromium at a time. A tall poster takes ~1 GB while it renders; two would not fit. |
| Every other queue           | 4 (`WORKER_CONCURRENCY`) | Exam auto-submits, roll-ups and retention wait on the database, not the CPU. 350 deadline jobs at ~100 ms each drain in under 10 s. |
| `shm_size`                  | 512 MB | Chromium's shared memory. The 64 MB default kills it mid-render on a long page.      |

## Redis

`maxmemory 384mb` with `noeviction`: BullMQ must never have a job evicted to
make room, so a full Redis refuses writes (and the health check shows it)
instead of silently losing an auto-submit. A live exam for 350 uses a few MB.

## When to move up

Watch the System page (G4). Move to a bigger VM or split the database onto
its own machine when, during a live exam:

- the save p95 in the load test report goes above 300 ms (the budget is 500);
- Postgres or web sits at its memory limit (container restarts in
  `docker compose ps`);
- the CPU stays above 80 % for minutes at a time.

Raising a limit is an edit to `docker/compose.prod.yml` and a deploy. Keep the
sum under about 10 GB on a 12 GB machine.
