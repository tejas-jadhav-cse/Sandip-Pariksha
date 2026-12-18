# Load test report

Phase 2 G5. Fill this in after running [load-test.md](load-test.md),
[failure-drills.md](failure-drills.md) and [lab-check.md](lab-check.md) on
the real server, and send it back. Copy the generators' summaries and the
sampler's peaks as they were printed. Leave a cell blank rather than guess.

## The run

| | |
| --- | --- |
| Date and time (IST) | |
| Done by | |
| Server | Oracle Free Arm / college server: ____ vCPU, ____ GB RAM, ____ GB disk |
| Release (`cat .deploy/current`) | |
| Generator PC and network | e.g. laptop on the college Wi-Fi / lab LAN, ____ Mbps |
| Anything else running on the server | |

## 1. Live exam: 350 students

Command: `node scripts/load/live-exam.mjs --url … --students 350 --minutes 10 --out live-exam.json`

| Measure | Budget | Result | Pass? |
| --- | --- | --- | --- |
| Signed in / in the lobby / paper opened | 350 / 350 / 350 | | |
| Sign-in p95 | (reported) | | — |
| Code → lobby p95 | (reported) | | — |
| Start broadcast p95 | < 2 s | | |
| Exam page p95 | (reported) | | — |
| Save p50 / p95 / p99 | p95 < 500 ms | | |
| Failed saves | 0 | | |
| Answers lost | 0 | | |
| Planned reconnects (failed) | 0 failed | | |
| Submitted | 350/350 | | |
| Generator exit code | 0 | | |

Generator summary, pasted:

```
(paste from "Students" down to the PASS/FAIL lines)
```

## 2. Server during the live exam

From `scripts/load/server-stats.sh` (the peaks it prints on Ctrl+C):

| | Peak CPU % | Peak memory MB | Limit (docs/deploy/tuning.md) |
| --- | --- | --- | --- |
| host | | | ____ GB total |
| web | | | 1536 |
| realtime | | | 768 |
| worker | | | 2304 |
| postgres | | | 2560 |
| redis | | | 512 |
| roadmaps | | | 256 |
| storage | | | 1024 |
| caddy | | | 256 |
| Postgres connections (max) | | | 80 |

```
(paste the "Peaks during the run" block)
```

## 3. Practice rush: 300 students

Command: `node scripts/load/practice-rush.mjs --url … --students 300 --out practice-rush.json`

| Step | p95 | Failed | Pass? (p95 < 2 s, 0 failed) |
| --- | --- | --- | --- |
| sign-in | | | — |
| home | | | |
| practice | | | |
| practice session | | | |
| roadmaps | | | |
| roadmap viewer | | | |
| roadmap index | | | |

```
(paste the summary)
```

## 4. Failure drills

| Drill | What students saw | Answers lost | Papers in | As expected? | Notes |
| --- | --- | --- | --- | --- | --- |
| 1. Worker stopped (auto-submit at the deadline?) | | | | | |
| 2. Redis restarted | | | | | |
| 3. App restarted (reconnect bar, how long?) | | | | | |
| 4. One PC offline 60 s | | | | | |
| 5. Disk at 91 % (UptimeRobot e-mail at ____, healthchecks.io at ____) | | — | — | | |

## 5. Lab check

| Lab | PCs checked | Browsers (versions) | Smallest screen | Problems found | Fixed? |
| --- | --- | --- | --- | --- | --- |
| | | | | | |

Printing: slips ✓/✗, roadmap ✓/✗, results PDF ✓/✗. Printer: ________

## 6. Cleanup

- [ ] `fixture.mjs cleanup` said *Removed 351 load-test accounts, 1 exam, 1 batch*
- [ ] `drill.sh status`: every service *healthy*, no fill file
- [ ] `/sa/system`: no red banner; the server-errors table shows nothing new
      apart from what the drills explain

## 7. Anything that surprised you

(slow pages, error messages, a lab PC that misbehaved, numbers that look
wrong)

Attach `live-exam.json`, `practice-rush.json` and the sampler's CSV if you can.
