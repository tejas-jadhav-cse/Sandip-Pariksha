# Reading the logs

Phase 2 G4. One page: where the logs are, how to follow them, and how to
find everything about one problem.

## Where they are

Every service writes its log to Docker, which keeps **5 files × 10 MB per
service** and deletes older ones (`docker/compose.prod.yml`, `logging`).
That is days of normal traffic, or hours on an exam day. Copy anything you
need to keep (see the end of this page).

| Service | Writes |
| --- | --- |
| `caddy` | One JSON line per request: time, address, method, path, status, duration, `request_id` |
| `web` | The app: sign-ins, saves, errors (JSON, one line each) |
| `realtime` | Live exams: lobby joins, starts, disconnects (JSON) |
| `worker` | Background jobs: auto-submit, roadmap rendering, the resource watch (JSON) |
| `roadmaps` | Refused roadmap requests (JSON; the ticket in the path is masked) |
| `backup` | Each backup and restore check, in plain text |
| `postgres`, `redis`, `storage` | Their own formats |

## Following them

On the server, in `/srv/sujc-lms`:

```bash
scripts/logs.sh web                        # the last 15 minutes, then live
scripts/logs.sh all                        # every service, each line prefixed with its name
scripts/logs.sh worker --since 2h          # from two hours ago
scripts/logs.sh web --errors               # warnings and errors only (Caddy: 5xx answers)
scripts/logs.sh web --pretty               # one readable line per entry
scripts/logs.sh caddy --no-follow --since 30m > caddy.log   # save a copy
```

`--errors` and `--pretty` need `jq` (`sudo apt-get install -y jq`; the server
guide installs it). Press **Ctrl+C** to stop following.

## What a line says

```json
{"at":"2026-12-18T04:12:09.311Z","level":"error","service":"web","message":"server.error",
 "route":"action:/s/exam/[attemptId]","method":"POST","requestId":"5f0c2b9e-…","error":"…"}
```

| Field | Meaning |
| --- | --- |
| `at` | When, in UTC (add 5:30 for IST) |
| `level` | `info` (normal), `warn` (worth a look), `error` (something failed) |
| `service` | Which process wrote it |
| `message` | What happened, as a short name: `server.error`, `worker.job_failed`, `resources.warn`, `realtime.unhandled_rejection`… |
| `requestId` | The request it was about (see below) |
| anything else | Details for that message |

## Following one request: the request ID

Caddy gives every request an ID and passes it along:

1. The browser gets it back in the `X-Request-Id` response header (browser
   developer tools → Network → the request → Headers).
2. Caddy's access log line has it as `request_id`.
3. Every app log line about the request has it as `requestId`.
4. If the request ended in an unhandled error, the **Server errors** table on
   `/sa/system` shows it in the *Request ID* column.

So, given an ID from any of those places:

```bash
scripts/logs.sh all --request 5f0c2b9e-1c2d-4e5f-8a9b-0c1d2e3f4a5b --since 6h --no-follow
```

prints every line, from every service, about that one request. When a
teacher reports "it showed an error at 10:40", look at `/sa/system` for an
error near that time, and search for its ID.

Background jobs have no request; their errors carry `job-<id>` instead.

## What is never in the logs

Passwords, session cookies, roadmap tickets, TOTP secrets and answer keys.
The logger masks any field whose name says it holds one (`password`, `token`,
`secret`, `cookie`, `authorization`, `totp`, `answerKey`, …), passwords in
connection addresses, and `password=`/`token=` in addresses
(`lib/logger.ts`, tested in `tests/unit/logger-redaction.test.ts`). Caddy
leaves cookies and `Authorization` headers out of its own log, and masks the
roadmap ticket. If you ever find a secret in a log, treat it as a bug.

The app logs internal user IDs, not names or PRNs, but Caddy's lines hold
every visitor's IP address and the pages they opened. Logs are personal data:
do not paste them anywhere public, and share only the lines a problem needs.

## Common messages

| Message | Means | Do |
| --- | --- | --- |
| `server.error` | An unhandled error; also on `/sa/system` | Search for its `requestId`; if it repeats, report it with the lines |
| `request.refused` | Someone opened a page their role does not allow | Nothing, unless it is many from one address |
| `worker.job_failed` | A background job threw; BullMQ may retry it | If it is `roadmap-ingest`, the teacher sees *Failed* on the roadmap |
| `resources.warn` / `resources.critical` | Disk or memory past 75/85 % or 90/95 % | See [monitoring.md](../deploy/monitoring.md#when-an-alert-arrives) |
| `realtime.sweep_failed` | Closing overdue papers failed once; it retries each minute | If it repeats, check the database |
| `worker.heartbeat_failed` | The worker could not reach Redis | Check `redis` in `scripts/dc.sh ps` |

## Keeping a copy

Before an important investigation scrolls away:

```bash
mkdir -p ~/incident-$(date +%F)
for s in caddy web realtime worker; do
  scripts/logs.sh "$s" --no-follow --since 6h > ~/incident-$(date +%F)/"$s".log
done
```
