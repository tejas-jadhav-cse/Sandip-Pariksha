# Monitoring: being told before the students notice

Phase 2 G4. Everything here is free: two free external services watch the
server from outside and e-mail you, and the super admin's **System health**
page (`/sa/system`) shows what is happening inside. Nothing needs a paid
error tracker.

| What watches | What it catches | Set up in |
| --- | --- | --- |
| UptimeRobot (free) | The site, the live exam server or the roadmap server is down or unreachable; backups are stale | [Step 1](#1-uptimerobot-is-the-site-up) |
| healthchecks.io (free) | The nightly backup did not run; the worker has stopped; the disk is 90 % full | [Step 2](#2-healthchecksio-did-the-scheduled-work-happen) |
| `/sa/system` | Everything above, plus memory, database size, active users, live exams, and the last 1,000 server errors | Nothing to set up |

## The health addresses

Every service answers a health check with JSON: an overall `status`, and one
entry per thing it depends on.

| Address | Service | Checks |
| --- | --- | --- |
| `https://APP_DOMAIN/api/health` | Web app | database, Redis, storage, worker, backup age, disk |
| `https://APP_DOMAIN/rt/health` | Live exam server | database, Redis, disk |
| `https://ROADMAP_DOMAIN/health` | Roadmap server | storage, disk |
| `https://APP_DOMAIN/api/health/backup` | Backups | the last backup succeeded and is under 26 hours old |

`status` is one of:

- **`ok`**: everything works.
- **`warn`**: something will hurt later but not now. The worker is not
  reporting, the backup is stale, or the disk is over 75 % full.
- **`down`**: something the service cannot work without (the database, Redis
  or storage) is unreachable, or the disk is over 90 % full.

The address answers **200 unless you add `?strict=1`**. With it, `down`
answers **503**, which is what an uptime monitor needs. Docker's own checks
call it without, so a few seconds of database trouble doesn't make Docker
restart the web app in the middle of an exam. Students' answers wait in their
browsers and are sent when the connection comes back.

Try it from any PC:

```powershell
curl.exe -s "https://APP_DOMAIN/api/health?strict=1"
```

The answers name no hosts, paths or error messages. They are public, and say
only whether each part works.

## 1. UptimeRobot: is the site up?

1. Sign up at <https://uptimerobot.com> (free plan: 50 monitors, checked
   every 5 minutes, e-mail alerts).
2. **Add New Monitor** four times, each of type **HTTP(s)**:

   | Friendly name | URL |
   | --- | --- |
   | LMS web | `https://APP_DOMAIN/api/health?strict=1` |
   | LMS live exams | `https://APP_DOMAIN/rt/health?strict=1` |
   | LMS roadmaps | `https://ROADMAP_DOMAIN/health?strict=1` |
   | LMS backups | `https://APP_DOMAIN/api/health/backup` |

3. Interval 5 minutes. Under **Alert contacts**, tick your e-mail. Add the
   head of department's e-mail as a second contact if they should hear too.
4. Optional: **Status pages** → a public page with the first three monitors,
   for faculty to check before an exam.

The backup monitor goes red within 5 minutes of the backup becoming stale
(no good backup for 26 hours) or failing.

## 2. healthchecks.io: did the scheduled work happen?

UptimeRobot asks "are you there?". healthchecks.io works the other way round:
the server pings it each time it finishes a job, and it e-mails you when the
pings **stop**. That catches a backup that never started, which no uptime
check can.

1. Sign up at <https://healthchecks.io> (free plan: 20 checks).
2. Make two checks:

   | Name | Period | Grace | Put its ping URL in `.env.production` as |
   | --- | --- | --- | --- |
   | LMS nightly backup | 1 day | 2 hours | `BACKUP_PING_URL` |
   | LMS worker | 15 minutes | 15 minutes | `WORKER_PING_URL` |

3. Apply the change: `scripts/deploy.sh <current tag>` (or
   `scripts/dc.sh up -d backup`).

What pings them:

- **The backup** pings after every run, or pings `/fail` when the run failed.
- **The worker** has no route to the internet (G2: if a teacher's roadmap ever
  tried to send data out, there is nowhere for it to go). So the worker
  measures the server every 15 minutes and writes the result into the
  database. The backup container, which can reach the internet, passes each
  new result on to healthchecks.io: as `/fail` when the disk or memory is
  critical, as an ordinary ping otherwise. If the worker stops, its results
  stop, the pings stop, and you are e-mailed after 30 minutes.

## 3. The System health page

Sign in as the super admin and open **System health** in the sidebar
(`/sa/system`). It shows:

- **Services**: the web app, the live exam server, the roadmap server, the
  worker, the database, Redis and storage, each *Up* or *Down*.
- **Active users now** (signed in and using the site in the last 5 minutes),
  **live exams in progress**, the **last backup**, and the **app version**.
- **Server resources**: disk (warns at 75 %, critical at 90 %), memory
  (warns at 85 %, critical at 95 %), database size and stored files. The
  worker measures these every 15 minutes, and the page says when it last
  did. If that was more than 30 minutes ago, the worker has stopped.
- **Server errors**: every unhandled error from the web app, the live exam
  server and the worker, with its time, route and request ID. The newest
  1,000 are kept. A "not allowed" page is not an error and is not listed.

Open it before every live exam. Everything should be *Up*, and no red banner
should be showing.

## When an alert arrives

| Alert | First look | Usual fix |
| --- | --- | --- |
| LMS web / live exams / roadmaps down | `scripts/dc.sh ps` | `scripts/dc.sh up -d <service>`; if it will not stay up, `scripts/logs.sh <service> --errors --since 1h` |
| Backups stale or failed | `/sa/backups` shows the reason | [backups.md](backups.md#knowing-it-works); `scripts/logs.sh backup --since 24h` |
| Worker check late | `/sa/system`, worker row | `scripts/dc.sh up -d worker`; then `scripts/logs.sh worker --errors` |
| Worker check `/fail` (disk or memory critical) | `/sa/system`, Server resources | Disk: `docker system df` shows what uses it; `docker image ls "sujc-lms/*"` lists the releases, and `docker image rm` the ones older than the previous release (keep that one: rollback needs it). Memory: `docker stats --no-stream` |
| Errors appearing on `/sa/system` | Copy the request ID | `scripts/logs.sh all --request <ID> --since 2h` shows every line about that request ([logs](../runbook/logs.md)) |
